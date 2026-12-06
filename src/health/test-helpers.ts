// Test-only helpers (not used by the app).
import { setAi } from './services/settings';
export { exportAll, deleteAll } from './services/data';
export const setAiForTest = () => setAi({ geminiKey: 'secret-key', geminiModel: 'gemini-test' });
