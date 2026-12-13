import { APP_VERSION } from '../../data/appReleases';
import { fetchLatestRelease } from './githubRelease';
import type { UpdateCheckResult } from './types';

export type {
  UpdateChannel,
  UpdateCheckResult,
  UpdateErrorCode,
  UpdateInfo,
  UpdateStatus,
} from './types';
export { compareVersions, isNewerVersion, normalizeVersion, parseVersion } from './compareVersions';
export { LATEST_RELEASE_URL, fetchLatestRelease, releasesPageUrl } from './githubRelease';
export {
  applyWebUpdate,
  isWebChannelRegistrationFailed,
  isWebUpdateReady,
  registerWebChannel,
  subscribeWebChannel,
  subscribeWebUpdate,
} from './webChannel';

/**
 * Единственная точка проверки обновления. Исключений не бросает: сбой сети —
 * это ошибка промиса, здесь она превращается в размеченный результат, чтобы
 * карточка показала причину инлайном.
 *
 * Канал один — GitHub Releases: установленная сборка (service worker) и архив
 * веб-сборки обновляются одним и тем же ответом, а ставит обновление автор.
 */
export async function checkForUpdates(): Promise<UpdateCheckResult> {
  return fetchLatestRelease(APP_VERSION);
}
