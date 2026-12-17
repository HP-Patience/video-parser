// Typeset locally so model output never has to reproduce the title or series layout.
export function coverArtwork(image: HTMLImageElement, title: string, caption: string, part: number | null, crop: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1600; canvas.height = 900;
  const ctx = canvas.getContext('2d')!;
  const accent = '#d5fa76', paper = '#faf9f2';
  const font = (size: number, weight = 700) => `${weight} ${size}px "Microsoft YaHei", "PingFang SC", sans-serif`;
  ctx.fillStyle = '#171a19'; ctx.fillRect(0, 0, 1600, 900);
  const scale = Math.max(764 / image.naturalWidth, 900 / image.naturalHeight);
  const width = 764 / scale, height = 900 / scale;
  ctx.drawImage(image, (image.naturalWidth - width) * crop, (image.naturalHeight - height) * crop, width, height, 836, 0, 764, 900);
  ctx.fillStyle = accent;
  ctx.fillRect(70, 76, 50, 26); ctx.fillRect(128, 76, 12, 26);
  ctx.font = 'bold 30px monospace'; ctx.fillText('VIDEO  /  ' + (part ? `P${String(part).padStart(2, '0')}` : 'ARCHIVE'), 164, 100);
  ctx.fillStyle = paper;
  const wrap = (text: string, limit: number) => {
    const lines: string[] = [];
    let line = '';
    for (const word of text.match(/(?:[a-zA-Z0-9]+|.)[，。！？、；：）】,.!?;:]*|\n/gu) || []) {
      if (word === '\n') { if (line.trim()) lines.push(line.trim()); line = ''; continue; }
      if (line.trim() && ctx.measureText(line + word).width > limit) { lines.push(line.trim()); line = ''; }
      if (!line && !word.trim()) continue;
      line += word;
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
  };
  const fit = (text: string) => {
    const chars = Array.from(text);
    if (ctx.measureText(text).width <= 690) return text;
    while (chars.length && ctx.measureText(chars.join('') + '…').width > 690) chars.pop();
    return chars.join('') + '…';
  };
  let size = 106;
  ctx.font = font(size);
  while (size > 62 && wrap(title, 690).length > Math.min(6, Math.floor(500 / (size * 1.22)))) {
    size -= 4; ctx.font = font(size);
  }
  const lines = wrap(title, 690);
  if (lines.length > 6) lines.splice(5, lines.length, lines.slice(5).join(''));
  const leading = Math.round(size * 1.22);
  lines.forEach((line, i) => ctx.fillText(fit(line), 66, 454 + (i - (lines.length - 1) / 2) * leading));
  ctx.fillStyle = accent; ctx.fillRect(70, 732, 72, 6);
  ctx.fillStyle = '#c7ceca'; ctx.font = font(34, 500);
  ctx.fillText(fit(caption), 70, 812);
  return canvas.toDataURL('image/jpeg', 0.95);
}
