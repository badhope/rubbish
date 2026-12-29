"""Submit manuscripts and manage your own SI6 publications."""

import argparse
import json
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlencode

from . import __version__
from .client import Client, Failure, request_key


KINDS = {
    "research": ("paper", "serious"),
    "absurd": ("paper", "absurd"),
    "free": ("tutorial", "serious"),
    "book": ("book", "serious"),
    "dataset": ("dataset", "serious"),
}
FIELDS = set(
    (
        "title authors author_affiliations year venue discipline subdiscipline article_section issue_part "
        "abstract preview keywords jel_codes tags download_url external_url doi corresponding_author_email "
        "license author_contributions funding coi_statement data_availability publish_at"
    ).split()
)
READ = {
    "whoami": "get_context",
    "rules": "get_editorial_rules",
    "show": "get_my_submission",
    "timeline": "get_my_submission_timeline",
    "reviews": "get_my_submission_reports",
    "list": "list_my_submissions",
}
WRITE = {
    "ack-rules": "acknowledge_rules",
    "edit": "update_my_submission",
    "save-body": "save_my_submission_body",
    "resubmit": "resubmit_my_submission",
    "respond": "respond_to_reviewers",
    "withdraw": "withdraw_my_submission",
}


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Failure("usage", message)


def integer(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return number


def confirmed(parser):
    parser.add_argument(
        "--confirm", action="store_true", required=True, help="Authorize this change."
    )


def page(parser):
    parser.add_argument(
        "--limit", type=integer, default=20, help="Results per page, 1–50."
    )
    parser.add_argument("--before", type=integer, help="Fetch IDs older than this ID.")


def parser():
    root = Parser(
        prog="si6",
        description=__doc__,
        epilog="Inputs are UTF-8. A filename of - reads standard input. Results and errors are JSON.",
    )
    root.add_argument(
        "--version", action="version", version="SI6 CLI " + __version__
    )
    sub = root.add_subparsers(dest="command", required=True)
    sub.add_parser("template", help="Print a local metadata template.").add_argument(
        "kind", choices=KINDS
    )
    sub.add_parser(
        "whoami", help="Show the current token's author identity and scopes."
    )
    sub.add_parser("rules", help="Read the current editorial rules.")
    ack = sub.add_parser("ack-rules", help="Acknowledge the version you have read.")
    ack.add_argument("version")
    confirmed(ack)
    for name in ("check", "submit"):
        p = sub.add_parser(
            name,
            help="Check a manuscript without creating it."
            if name == "check"
            else "Send a manuscript to the editorial queue.",
        )
        p.add_argument("metadata", metavar="METADATA.json")
        p.add_argument(
            "--body", metavar="MANUSCRIPT.md", help="UTF-8 Markdown or text."
        )
        p.add_argument(
            "--file",
            metavar="ORIGINAL",
            help="Preserve the original and convert to text if --body is omitted.",
        )
        if name == "submit":
            confirmed(p)
    own = sub.add_parser("list", help="List your submissions, newest first.")
    page(own)
    own.add_argument("--status")
    for name, help_text in (
        ("show", "Read your manuscript and its actual publication status."),
        ("timeline", "Read the history of your manuscript."),
        ("reviews", "Read the review reports released to you."),
    ):
        p = sub.add_parser(name, help=help_text)
        p.add_argument("id", type=integer)
        if name == "show":
            p.add_argument(
                "--body", action="store_true", help="Include the stored Markdown."
            )
    for name, help_text in (
        ("edit", "Update supplied metadata fields only."),
        ("save-body", "Save corrected Markdown."),
        ("resubmit", "Send a requested revision."),
        ("respond", "Respond to review comments."),
        ("withdraw", "Withdraw your manuscript."),
    ):
        p = sub.add_parser(name, help=help_text)
        p.add_argument("id", type=integer)
        if name == "edit":
            p.add_argument("patch", metavar="PATCH.json")
        elif name in ("save-body", "respond"):
            p.add_argument("text", metavar="TEXT_FILE")
        elif name == "resubmit":
            p.add_argument("--note")
            p.add_argument(
                "--file",
                metavar="REVISION",
                help="Upload the revised original and resubmit in one transaction.",
            )
        elif name == "withdraw":
            p.add_argument("--reason", required=True)
        if name in ("edit", "save-body", "resubmit"):
            p.add_argument(
                "--expect-version",
                type=integer,
                help="Reject changes to a different revision.",
            )
        confirmed(p)
    topics = sub.add_parser(
        "topic", help="Manage signed forum discussions and questions."
    ).add_subparsers(dest="action", required=True)
    page(topics.add_parser("list", help="List your own topics."))
    topics.add_parser(
        "show", help="Read your own topic and moderation status."
    ).add_argument("id", type=integer)
    new = topics.add_parser(
        "publish", help="Publish a discussion or question through forum moderation."
    )
    new.add_argument("kind", choices=("discussion", "question"))
    new.add_argument("--title", required=True)
    new.add_argument("--body", required=True, metavar="TEXT_FILE")
    new.add_argument("--board", help="Forum board slug. Omit for automatic routing.")
    new.add_argument(
        "--paper-id", type=integer, help="Link an existing published work."
    )
    new.add_argument("--fictional", action="store_true")
    confirmed(new)
    change = topics.add_parser("edit", help="Edit your topic.")
    change.add_argument("id", type=integer)
    change.add_argument("--title")
    change.add_argument("--body", metavar="TEXT_FILE")
    confirmed(change)
    remove = topics.add_parser("delete", help="Remove your own forum topic.")
    remove.add_argument("id", type=integer)
    confirmed(remove)
    return root


def read(path, *, binary=False):
    cap = 50 * 1024**2 if binary else 2 * 1024**2
    if path == "-":
        if binary:
            raise Failure(
                "input", "--file needs a named file with its original extension."
            )
        raw = sys.stdin.buffer.read(cap + 1)
    else:
        with Path(path).open("rb") as stream:
            raw = stream.read(cap + 1)
    if not raw or len(raw) > cap:
        raise Failure("input", f"{path}: empty or exceeds {cap} bytes")
    if binary:
        return Path(path).name, raw
    try:
        return raw.decode("utf-8-sig").replace("\r\n", "\n")
    except UnicodeDecodeError:
        raise Failure(
            "encoding",
            "Use UTF-8 text for --body and JSON, or --file for original documents.",
        ) from None


def metadata(path, *, patch=False):
    try:
        data = json.loads(read(path))
    except ValueError:
        raise Failure("invalid_metadata", "Expected a UTF-8 JSON object.") from None
    if not isinstance(data, dict) or not data:
        raise Failure("invalid_metadata", "Expected a nonempty JSON object.")
    unknown = sorted(data.keys() - FIELDS - {"kind"})
    if unknown:
        raise Failure("unknown_fields", unknown)
    if "kind" in data or not patch:
        kind = data.pop("kind", None)
        if not isinstance(kind, str) or kind not in KINDS:
            raise Failure("invalid_kind", {"allowed": list(KINDS)})
        data["type"], data["track"] = KINDS[kind]
    return data


def paging(a):
    if a.limit > 50:
        raise Failure("invalid_limit", "Use --limit 1 through 50.")
    return {"limit": a.limit, **({"before_id": a.before} if a.before else {})}


def manuscript(a, client):
    if a.metadata == a.body == "-":
        raise Failure("input", "Only one input may use stdin at a time.")
    fields = metadata(a.metadata)
    if a.body:
        fields["body_markdown"] = read(a.body)
    original = read(a.file, binary=True) if a.file else None
    if not (
        original
        or fields.get("body_markdown")
        or fields.get("external_url")
        or fields.get("download_url")
    ):
        raise Failure(
            "input",
            "Provide --body, --file, or an accessible work URL in the metadata.",
        )
    if a.command == "submit":
        fields["idempotency_key"] = request_key("submission", fields, original)
        fields["confirm"] = True
    if original:
        return client.request(
            "POST",
            "/author/submissions/" + a.command + "-file",
            {"metadata": json.dumps(fields, ensure_ascii=False)},
            file=original,
        )
    return client.tool(
        "submit_paper" if a.command == "submit" else "preflight_submission", fields
    )


def topic(a, client):
    path = "/author/topics"
    if a.action == "list":
        return client.request("GET", path + "?" + urlencode(paging(a)))
    if a.action == "publish":
        fields = {
            "kind": a.kind,
            "title": a.title,
            "body": read(a.body),
            "is_fictional": a.fictional,
        }
        if a.board:
            fields["board_slug"] = a.board
        if a.paper_id:
            fields["paper_id"] = a.paper_id
        return client.request("POST", path, fields, key=request_key("forum", fields))
    path += "/" + str(a.id)
    if a.action == "show":
        return client.request("GET", path)
    if a.action == "delete":
        client.request("DELETE", path)
        return {"id": a.id, "deleted": True}
    patch = {}
    if a.title is not None:
        patch["title"] = a.title
    if a.body:
        patch["body"] = read(a.body)
    if not patch:
        raise Failure("input", "Provide --title or --body to edit a topic.")
    return client.request("PATCH", path, patch)


def execute(a, client):
    command = a.command
    if command in ("check", "submit"):
        return manuscript(a, client)
    if command == "topic":
        return topic(a, client)
    args = {"submission_id": a.id} if hasattr(a, "id") else {}
    if command == "list":
        args.update(paging(a))
        if a.status:
            args["status_filter"] = a.status
    if command == "show":
        args["include_body"] = a.body
    if command in READ:
        return client.tool(READ[command], args)
    args["confirm"] = True
    if getattr(a, "expect_version", None):
        args["expected_latest_version"] = a.expect_version
    if command == "ack-rules":
        args["rules_version"] = a.version
    elif command == "edit":
        args["patch"] = metadata(a.patch, patch=True)
    elif command == "save-body":
        args["content"] = read(a.text)
    elif command == "respond":
        args["response"] = read(a.text)
    elif command == "withdraw":
        args["reason"] = a.reason
    elif command == "resubmit":
        if a.note:
            args["note"] = a.note
        if a.file:
            args.pop("submission_id")
            return client.request(
                "POST",
                f"/author/submissions/{a.id}/resubmit-file",
                args,
                file=read(a.file, binary=True),
            )
    return client.tool(WRITE[command], args)


def emit(value, stream):
    print(json.dumps(value, ensure_ascii=False, allow_nan=False), file=stream)


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    try:
        a = parser().parse_args(argv)
        if a.command == "template":
            emit(
                {
                    "kind": a.kind,
                    "title": "",
                    "authors": [],
                    "year": date.today().year,
                    "discipline": "",
                    "abstract": "",
                },
                sys.stdout,
            )
            return 0
        result = execute(a, Client())
        if a.command == "check" and result.get("ok") is False:
            raise Failure("preflight_failed", result, 4)
        emit({"ok": True, "data": result}, sys.stdout)
        return 0
    except Failure as exc:
        emit({"ok": False, "error": exc.value}, sys.stderr)
        return exc.exit_code
    except (OSError, ValueError) as exc:
        emit({"ok": False, "error": {"code": "input", "detail": str(exc)}}, sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
