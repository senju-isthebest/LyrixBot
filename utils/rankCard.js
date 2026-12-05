const { createCanvas, Image } = require('@napi-rs/canvas');
const { request } = require('undici');
const { resolveRankCardTheme, hexToRgba } = require('./rankCardThemes');

const WIDTH = 900;
const HEIGHT = 280;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function generateRankCard(data) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  const T = resolveRankCardTheme(data.theme);

  const bgGradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bgGradient.addColorStop(0, T.bg0);
  bgGradient.addColorStop(1, T.bg1);
  ctx.fillStyle = bgGradient;
  roundRect(ctx, 0, 0, WIDTH, HEIGHT, 28);
  ctx.fill();

  const glow1 = ctx.createRadialGradient(120, 60, 10, 120, 60, 260);
  glow1.addColorStop(0, hexToRgba(T.accent1, 0.35));
  glow1.addColorStop(1, hexToRgba(T.accent1, 0));
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const glow2 = ctx.createRadialGradient(WIDTH - 100, HEIGHT - 40, 10, WIDTH - 100, HEIGHT - 40, 260);
  glow2.addColorStop(0, hexToRgba(T.accent2, 0.28));
  glow2.addColorStop(1, hexToRgba(T.accent2, 0));
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.strokeStyle = `rgba(${T.glass},0.12)`;
  ctx.lineWidth = 2;
  roundRect(ctx, 2, 2, WIDTH - 4, HEIGHT - 4, 26);
  ctx.stroke();

  const avatarSize = 160;
  const avatarX = 60;
  const avatarY = (HEIGHT - avatarSize) / 2;

  try {
    const { body, statusCode } = await request(data.avatarUrl);
    if (statusCode >= 400) throw new Error(`avatar fetch failed: ${statusCode}`);
    const buffer = Buffer.from(await body.arrayBuffer());
    const img = new Image();
    img.src = buffer;

    if (!img.width || !img.height) throw new Error('invalid image data (0x0)');

    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, avatarX, avatarY, avatarSize, avatarSize);
    ctx.restore();
  } catch {
    const fallbackGradient = ctx.createLinearGradient(avatarX, avatarY, avatarX + avatarSize, avatarY + avatarSize);
    fallbackGradient.addColorStop(0, '#2a2d3a');
    fallbackGradient.addColorStop(1, '#3d4159');
    ctx.fillStyle = fallbackGradient;
    ctx.beginPath();
    ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2, true);
    ctx.fill();
  }

  // إطار متوهّج حول الأفاتار
  const ringGradient = ctx.createLinearGradient(avatarX, avatarY, avatarX + avatarSize, avatarY + avatarSize);
  ringGradient.addColorStop(0, T.accent1);
  ringGradient.addColorStop(1, T.accent2);
  ctx.strokeStyle = ringGradient;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2 + 3, 0, Math.PI * 2, true);
  ctx.stroke();

  const textX = avatarX + avatarSize + 40;

  ctx.fillStyle = T.text1;
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(data.username, textX, 78);

  if (data.tierName) {
    ctx.fillStyle = T.text2;
    ctx.font = '24px sans-serif';
    ctx.fillText(data.tierName, textX, 115);
  }

  ctx.fillStyle = T.accent1;
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(`${data.points.toLocaleString()} PTS`, textX, 165);

  ctx.fillStyle = T.accent2;
  ctx.font = '24px sans-serif';
  ctx.fillText(data.rank ? `RANK #${data.rank}` : 'UNRANKED', textX, 200);

  const barX = textX;
  const barY = 225;
  const barW = WIDTH - textX - 60;
  const barH = 16;
  const progress = Math.max(0, Math.min(1, data.progress ?? 0));

  ctx.fillStyle = `rgba(${T.glass},0.08)`;
  roundRect(ctx, barX, barY, barW, barH, 8);
  ctx.fill();

  if (progress > 0) {
    const fillGradient = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fillGradient.addColorStop(0, T.accent1);
    fillGradient.addColorStop(1, T.success);
    ctx.fillStyle = fillGradient;
    roundRect(ctx, barX, barY, barW * progress, barH, 8);
    ctx.fill();
  }

  return canvas.encode('png');
}

module.exports = { generateRankCard };
