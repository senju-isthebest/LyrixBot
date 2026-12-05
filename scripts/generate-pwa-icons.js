const { createCanvas } = require('@napi-rs/canvas');
const fs = require('fs');
const path = require('path');

function drawIcon(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const s = size / 512; // نسبة القياس مقارنة بالـ SVG الأصلي (512x512)

  // خلفية بزوايا دائرية
  const radius = 96 * s;
  ctx.fillStyle = '#05060f';
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.arcTo(size, 0, size, size, radius);
  ctx.arcTo(size, size, 0, size, radius);
  ctx.arcTo(0, size, 0, 0, radius);
  ctx.arcTo(0, 0, size, 0, radius);
  ctx.closePath();
  ctx.fill();

  // تدرج لوني مطابق للـ SVG
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0, '#7f5af0');
  gradient.addColorStop(0.5, '#2cb1ff');
  gradient.addColorStop(1, '#ff2ee6');

  // الدائرة الخارجية (الحلقة)
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 18 * s;
  ctx.beginPath();
  ctx.arc(256 * s, 256 * s, 180 * s, 0, Math.PI * 2);
  ctx.stroke();

  // شكل الـ L (شعار Lyrix)
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(180 * s, 320 * s);
  ctx.lineTo(180 * s, 200 * s);
  ctx.lineTo(220 * s, 200 * s);
  ctx.lineTo(220 * s, 288 * s);
  ctx.lineTo(300 * s, 288 * s);
  ctx.lineTo(300 * s, 320 * s);
  ctx.closePath();
  ctx.fill();

  // النقطة العلوية
  ctx.beginPath();
  ctx.arc(330 * s, 200 * s, 22 * s, 0, Math.PI * 2);
  ctx.fill();

  return canvas.encode('png');
}

async function main() {
  const outDir = path.join(__dirname, '..', 'dashboard', 'public', 'icons');
  const sizes = [192, 512];

  for (const size of sizes) {
    const buffer = await drawIcon(size);
    const outPath = path.join(outDir, `icon-${size}.png`);
    fs.writeFileSync(outPath, buffer);
    console.log(`✅ ${outPath}`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
