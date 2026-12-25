// 玩家檔案：戰績、成就、排行榜。邏輯在 _profile.js，這裡只接上正式的私人 Blob 商店。
import { createApi, blobStore } from './_profile.js';
export const config = { maxDuration: 20 };
export default { fetch: createApi({ store: blobStore() }) };
