export {
  AI_PROVIDER_PRESETS,
  DEFAULT_TUTOR_ENDPOINT,
  DEFAULT_TUTOR_MODEL,
  DEFAULT_TUTOR_SETTINGS,
  detectAiProviderId,
  getAiProviderPreset,
  normalizeChatEndpoint,
  normalizeTutorSettings,
} from './config'
export {
  buildTutorMessages,
  extractCompletionText,
  isLoopbackEndpoint,
  normalizeTutorText,
  planTutorRequest,
  validateTutorEndpoint,
} from './protocol'
export { askTutor, completeChat, testTutorConnection } from './transport'
export type { TutorSettings } from '../../data/records'
export type {
  AskTutorInput,
  TutorApiMessage,
  TutorChatMessage,
  TutorErrorCode,
  TutorCompletionRequest,
  TutorMode,
  TutorOutcome,
} from './types'
