// 嗆聲：預設代碼與自打文字的清洗。房主端與畫面共用，不碰 DOM。
export const TAUNT_MAX = 20;
export const TAUNTS = { down: '👎', joker: 'Joker🤡', thanks: '大感謝~', thats: '就這？', lol: '笑死', again: '再來啊', wilted: '等到花都謝了', mercy: '手下留情啦' };

/** 只回 { code } 或 { text }，其他一律 null。超過 20 字直接拒絕，不幫忙截斷。 */
export function cleanTaunt(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.code !== undefined) return typeof raw.code === 'string' && Object.prototype.hasOwnProperty.call(TAUNTS, raw.code) ? { code: raw.code } : null;
  if (typeof raw.text !== 'string' || raw.text.length > 200) return null;
  // 換行與定位字元當成空格；其他控制字元、零寬與左右翻轉字元拿掉（U+200D 留著，組合表情要用）
  const text = raw.text.replace(/[\t\n\v\f\r\u0085\u2028\u2029]+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  return /[^\s\u200d\ufe0f]/u.test(text) && [...text].length <= TAUNT_MAX ? { text } : null;
}
