// 帳號與密碼的規則，伺服器與畫面共用。
export const cleanUser = s => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const COMMON = 'password passw0rd password1 password12 password123 iloveyou sunshine princess football baseball superman pokemon1 minecraft minecraft1 qwertyui qwerty12 qwerty123 qwertyuiop asdfghjk asdfghjkl zxcvbnm1 1q2w3e4r 1qaz2wsx q1w2e3r4 abcd1234 abc12345 a1234567 a12345678 a123456789 aa123456 aa12345678 letmein1 welcome1 admin123 administrator 12341234 11223344 12344321 88888888 5201314520 letsplay'.split(' ');
const RUNS = ['01234567890123456789', 'abcdefghijklmnopqrstuvwxyz']; // 連號，正著倒著都算
/** 可以用回空字串，不行回中文原因。 */
export function userProblem(user) { return /^[a-z0-9_]{3,16}$/.test(cleanUser(user)) ? '' : '帳號要 3 到 16 個字，只能用英文、數字和底線'; }
export function passwordProblem(pw, user) {
  if (typeof pw !== 'string' || [...pw].length < 8) return '密碼至少要 8 個字';
  if (pw.length > 100) return '密碼太長了，最多 100 個字';
  const p = pw.toLowerCase(), back = [...p].reverse().join('');
  if (p === cleanUser(user)) return '密碼不能和帳號一樣';
  if (COMMON.includes(p) || new Set(p).size < 3 || RUNS.some(r => r.includes(p) || r.includes(back))) return '這個密碼太容易猜到，換一個';
  return '';
}
