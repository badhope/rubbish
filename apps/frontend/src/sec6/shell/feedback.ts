/** Feedback lives in the header, the phone menu and the footer now; they all open the same existing form. */
export const FEEDBACK_EVENT = 'sec6:feedback'

export const openFeedback = () => window.dispatchEvent(new CustomEvent(FEEDBACK_EVENT))
