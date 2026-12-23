import '@testing-library/jest-dom/vitest'
import { randomUUID } from 'node:crypto'

// vmThreads exposes Node's process-wide channels to otherwise independent jsdom files.
// Keep tabs in one simulated browser connected without signing out other tests' users.
const NativeBroadcastChannel = globalThis.BroadcastChannel
if (typeof NativeBroadcastChannel === 'function') {
  const browserId = randomUUID()
  globalThis.BroadcastChannel = class extends NativeBroadcastChannel {
    constructor(name: string) {
      super(`${browserId}:${name}`)
    }
  }
}

// English copy lives in a lazy chunk in the app; unit tests call text()/translateText()
// synchronously, so install the dictionary once per test worker.
import * as englishDictionary from '@/lib/i18n-dictionary'
import { installEnglishDictionary } from '@/lib/i18n'

installEnglishDictionary(englishDictionary)
