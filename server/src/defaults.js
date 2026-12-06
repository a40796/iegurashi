// 新帳本的預設分類，建立後使用者可以自行增刪改
export const DEFAULT_CATEGORIES = [
  ['餐飲', '食', 'food', 'expense'], ['交通', '行', 'transport', 'expense'], ['居家', '家', 'home', 'expense'],
  ['購物', '購', 'shopping', 'expense'], ['居住', '住', 'housing', 'expense', true], ['醫療', '醫', 'care', 'expense'],
  ['娛樂', '樂', 'baby', 'expense'], ['旅遊', '旅', 'transport', 'expense'], ['其他', '他', 'other', 'expense'],
  ['薪資支出', '扣', 'other', 'expense', true],
  ['薪資', '薪', 'home', 'income'], ['獎金', '獎', 'home', 'income'], ['津貼', '補', 'home', 'income'],
  ['紅包', '紅', 'home', 'income'], ['股息', '息', 'home', 'income'], ['其他收入', '收', 'home', 'income'],
];
export const MEMBER_COLORS = ['transport', 'baby', 'food', 'home', 'shopping', 'care'];
