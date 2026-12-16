export function deceptiveDisplayText(value: string): boolean {
  return /[\p{Cc}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u.test(value) ||
    /(?<!\p{Extended_Pictographic}\ufe0f?\p{Emoji_Modifier}?)\u200d|\u200d(?![\p{Extended_Pictographic}\p{Emoji_Modifier}])/u.test(value);
}
