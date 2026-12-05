function escapeXml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function reconstructPointsSeries(currentPoints, historyDesc) {
  const series = [currentPoints];
  let running = currentPoints;
  for (const h of historyDesc) {
    running -= h.delta;
    series.unshift(Math.max(0, running));
  }
  return series;
}

function buildSparklineSVG(values, { width = 280, height = 60, color = '#7f5af0', fillOpacity = 0.15, title } = {}) {
  if (!values || values.length < 2) {
    return `<svg width="${width}" height="${height}" role="img" aria-label="لا توجد بيانات كافية لعرض الرسم البياني"><text x="50%" y="50%" fill="#6b7280" font-size="11" text-anchor="middle" dominant-baseline="middle">لا توجد بيانات كافية</text></svg>`;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const padX = 4;
  const stepX = (width - padX * 2) / (values.length - 1);
  const pad = 6;

  const points = values.map((v, i) => {
    const x = padX + i * stepX;
    const y = pad + (height - pad * 2) * (1 - (v - min) / range);
    return [x, y];
  });

  const linePath = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${(width - padX).toFixed(1)},${height} L${padX},${height} Z`;

  const lastPoint = points[points.length - 1];

  const first = values[0];
  const last = values[values.length - 1];
  const trend = last > first ? 'بارتفاع' : last < first ? 'بانخفاض' : 'مستقرة';
  const accessibleTitle = escapeXml(title || `اتجاه القيم ${trend}: من ${first} إلى ${last} عبر ${values.length} نقطة`);

  return `
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img">
  <title>${accessibleTitle}</title>
  <path d="${areaPath}" fill="${color}" fill-opacity="${fillOpacity}" stroke="none"/>
  <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
  <circle cx="${lastPoint[0].toFixed(1)}" cy="${lastPoint[1].toFixed(1)}" r="3.5" fill="${color}"/>
</svg>`.trim();
}

function buildBarChartSVG(data, { width = 320, height = 140, color = '#7f5af0' } = {}) {
  if (!data || data.length === 0) {
    return `<svg width="${width}" height="${height}" role="img" aria-label="لا توجد بيانات كافية لعرض الرسم البياني"><text x="50%" y="50%" fill="#6b7280" font-size="11" text-anchor="middle" dominant-baseline="middle">لا توجد بيانات كافية</text></svg>`;
  }

  const max = Math.max(...data.map((d) => d.value), 1);
  const padTop = 8;
  const labelHeight = 18;
  const chartHeight = height - labelHeight - padTop;
  const barGap = 6;
  const barWidth = (width - barGap * (data.length + 1)) / data.length;

  const bars = data.map((d, i) => {
    const barHeight = Math.max(2, (d.value / max) * chartHeight);
    const x = barGap + i * (barWidth + barGap);
    const y = padTop + (chartHeight - barHeight);
    const safeLabel = escapeXml(d.label);
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" fill="${color}" rx="3"/>
      <text x="${(x + barWidth / 2).toFixed(1)}" y="${height - 4}" fill="#9ca3af" font-size="10" text-anchor="middle">${safeLabel}</text>
      <text x="${(x + barWidth / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" fill="#e5e7eb" font-size="10" text-anchor="middle">${d.value}</text>
    `;
  }).join('');

  const accessibleTitle = escapeXml(data.map((d) => `${d.label}: ${d.value}`).join('، '));

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img"><title>${accessibleTitle}</title>${bars}</svg>`.trim();
}

module.exports = { reconstructPointsSeries, buildSparklineSVG, buildBarChartSVG };
