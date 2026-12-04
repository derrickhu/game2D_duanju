import { CLOUD_SYNC_META_KEY, SAVE_KEY } from '@/config/CloudConfig';
import { PersistService } from '@/core/PersistService';
import { Platform } from '@/core/PlatformService';
import { CloudSyncManager } from '@/managers/CloudSyncManager';
import { createSave, normalizeSave, type GameSave } from '@/sim/save';

export const TUTORIAL_DONE = 99;

class SaveManagerClass {
  data: GameSave = createSave();

  load(): GameSave {
    const raw = PersistService.readJSON<GameSave>(SAVE_KEY);
    this.data = normalizeSave(raw, Date.now());
    if (CloudSyncManager.accountTutorialCompleted && this.data.tutorialStep < TUTORIAL_DONE) {
      this.data.tutorialStep = TUTORIAL_DONE;
    }
    this.flush();
    return this.data;
  }

  replace(next: GameSave): void {
    this.data = next;
    this.flush();
  }

  /** GM 一键清空存档：纯本地模式直接移除本地存储，云同步启用时覆写全新初始档并重置新手标记 */
  reset(): GameSave {
    const fresh = createSave(Date.now());
    this.data = fresh;
    if (CloudSyncManager.enabled) {
      CloudSyncManager.noteTutorialReset();
      this.flush();
    } else {
      PersistService.remove(SAVE_KEY, { markDirty: false });
      Platform.removeStorageSync(CLOUD_SYNC_META_KEY);
    }
    return this.data;
  }

  flush(): void {
    PersistService.writeJSON(SAVE_KEY, this.data);
  }
}

export const SaveManager = new SaveManagerClass();
