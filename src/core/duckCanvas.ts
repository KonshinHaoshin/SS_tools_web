import { rgbaToRgb } from './pngGuard';

/**
 * 鸭鸭图载体画布生成器（支持浏览器 OffscreenCanvas 与纯像素回退，零 DOM 依赖）。
 * 风格与 copyangle/SS_tools 的经典卡通鸭子图保持一致，同时支持用户自定义伪装载体图。
 */

function fillEllipse(
  rgb: Uint8Array,
  size: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  fill: [number, number, number],
  outline?: [number, number, number],
  outlineWidth = 0
) {
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const rx = (x1 - x0) * 0.5;
  const ry = (y1 - y0) * 0.5;
  const irx = Math.max(1, rx - outlineWidth);
  const iry = Math.max(1, ry - outlineWidth);

  const minX = Math.max(0, Math.floor(x0));
  const maxX = Math.min(size - 1, Math.ceil(x1));
  const minY = Math.max(0, Math.floor(y0));
  const maxY = Math.min(size - 1, Math.ceil(y1));

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const ny2 = (dy * dy) / (ry * ry);
    const iny2 = (dy * dy) / (iry * iry);
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const d = (dx * dx) / (rx * rx) + ny2;
      if (d <= 1) {
        const idx = (y * size + x) * 3;
        if (outline && outlineWidth > 0 && (dx * dx) / (irx * irx) + iny2 > 1) {
          rgb[idx] = outline[0];
          rgb[idx + 1] = outline[1];
          rgb[idx + 2] = outline[2];
        } else {
          rgb[idx] = fill[0];
          rgb[idx + 1] = fill[1];
          rgb[idx + 2] = fill[2];
        }
      }
    }
  }
}

function pointInPolygon(px: number, py: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function fillPolygon(
  rgb: Uint8Array,
  size: number,
  pts: [number, number][],
  fill: [number, number, number]
) {
  let minX = size,
    maxX = 0,
    minY = size,
    maxY = 0;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(size - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(size - 1, Math.ceil(maxY));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (pointInPolygon(x, y, pts)) {
        const idx = (y * size + x) * 3;
        rgb[idx] = fill[0];
        rgb[idx + 1] = fill[1];
        rgb[idx + 2] = fill[2];
      }
    }
  }
}

/**
 * 绘制经典鸭鸭图到 RGB 缓冲区（优先使用 OffscreenCanvas 渲染矢量抗锯齿与中英文标题，
 * 在无 OffscreenCanvas 环境如 Node/Vitest 下自动回退至纯像素光栅化）。
 */
export function buildDuckCarrierRgb(size: number, title = ''): Uint8Array {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // 天空蓝背景 (#99ccff)
      ctx.fillStyle = '#99ccff';
      ctx.fillRect(0, 0, size, size);

      const drawEllipse = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        fill: string,
        stroke?: string,
        lw = 0
      ) => {
        ctx.beginPath();
        ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke && lw > 0) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
      };

      const scaleLine = Math.max(2, Math.round(size / 160));
      // 鸭身
      drawEllipse(
        size * 0.2,
        size * 0.35,
        size * 0.8,
        size * 0.85,
        'rgb(255, 223, 94)',
        'rgb(255, 190, 60)',
        scaleLine * 1.2
      );
      // 鸭头
      drawEllipse(
        size * 0.35,
        size * 0.15,
        size * 0.65,
        size * 0.45,
        'rgb(255, 223, 94)',
        'rgb(255, 190, 60)',
        scaleLine * 1.2
      );
      // 翅膀
      drawEllipse(
        size * 0.4,
        size * 0.55,
        size * 0.75,
        size * 0.75,
        'rgb(255, 200, 70)',
        'rgb(255, 190, 60)',
        scaleLine
      );

      // 鸭嘴
      ctx.beginPath();
      ctx.moveTo(size * 0.65, size * 0.32);
      ctx.lineTo(size * 0.78, size * 0.36);
      ctx.lineTo(size * 0.68, size * 0.4);
      ctx.lineTo(size * 0.6, size * 0.38);
      ctx.closePath();
      ctx.fillStyle = 'rgb(255, 153, 51)';
      ctx.fill();
      ctx.strokeStyle = 'rgb(200, 120, 30)';
      ctx.lineWidth = Math.max(1.5, scaleLine * 0.6);
      ctx.stroke();

      // 眼睛
      drawEllipse(size * 0.56, size * 0.24, size * 0.6, size * 0.28, '#111111');
      drawEllipse(size * 0.47, size * 0.24, size * 0.51, size * 0.28, '#111111');

      // 水波纹
      ctx.beginPath();
      ctx.ellipse(
        size * 0.5,
        size * 0.825,
        size * 0.4,
        size * 0.075,
        0,
        (10 * Math.PI) / 180,
        (170 * Math.PI) / 180
      );
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, scaleLine);
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(
        size * 0.5,
        size * 0.855,
        size * 0.35,
        size * 0.075,
        0,
        (10 * Math.PI) / 180,
        (170 * Math.PI) / 180
      );
      ctx.strokeStyle = '#f0f0f0';
      ctx.lineWidth = Math.max(1.5, scaleLine * 0.7);
      ctx.stroke();

      // 标题文字（避开左上 40% x 8% 水印跳过区）
      if (title.trim()) {
        const fsTitle = Math.max(16, Math.round(size * 0.052));
        ctx.font = `700 ${fsTitle}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
        ctx.fillStyle = '#0f172a';
        ctx.textBaseline = 'top';
        const margin = Math.round(size * 0.06);
        const ty = Math.max(Math.round(size * 0.1), margin);
        ctx.fillText(title.trim().slice(0, 30), margin, ty, size - margin * 2);
      }

      // 底部版本标识
      const fsVer = Math.max(12, Math.round(size * 0.024));
      ctx.font = `600 ${fsVer}px "Segoe UI", monospace`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('SS_tools Web · V1.2', size / 2, size - Math.round(size * 0.035));

      const imageData = ctx.getImageData(0, 0, size, size);
      return rgbaToRgb(imageData.data);
    }
  }

  // 纯像素回退渲染（Node / Vitest 等无 OffscreenCanvas 环境）
  const rgb = new Uint8Array(size * size * 3);
  for (let i = 0; i < rgb.length; i += 3) {
    rgb[i] = 153;
    rgb[i + 1] = 204;
    rgb[i + 2] = 255;
  }
  const strokeW = Math.max(2, Math.round(size / 160));
  fillEllipse(
    rgb,
    size,
    size * 0.2,
    size * 0.35,
    size * 0.8,
    size * 0.85,
    [255, 223, 94],
    [255, 190, 60],
    strokeW
  );
  fillEllipse(
    rgb,
    size,
    size * 0.35,
    size * 0.15,
    size * 0.65,
    size * 0.45,
    [255, 223, 94],
    [255, 190, 60],
    strokeW
  );
  fillEllipse(
    rgb,
    size,
    size * 0.4,
    size * 0.55,
    size * 0.75,
    size * 0.75,
    [255, 200, 70],
    [255, 190, 60],
    strokeW
  );
  fillPolygon(
    rgb,
    size,
    [
      [size * 0.65, size * 0.32],
      [size * 0.78, size * 0.36],
      [size * 0.68, size * 0.4],
      [size * 0.6, size * 0.38],
    ],
    [255, 153, 51]
  );
  fillEllipse(rgb, size, size * 0.56, size * 0.24, size * 0.6, size * 0.28, [0, 0, 0]);
  fillEllipse(rgb, size, size * 0.47, size * 0.24, size * 0.51, size * 0.28, [0, 0, 0]);
  return rgb;
}

/**
 * 将用户自定义伪装载体图缩放至满足容量的最小尺寸（保持宽高比或按需放大）。
 */
export function prepareCustomCarrierRgb(
  carrierRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  requiredBits: number,
  lsbBits: number,
  skipWRatio: number,
  skipHRatio: number
): { rgb: Uint8Array; width: number; height: number } {
  const usableBitsFor = (w: number, h: number) => {
    const sw = Math.floor(w * skipWRatio);
    const sh = Math.floor(h * skipHRatio);
    return (w * h - sw * sh) * 3 * lsbBits;
  };

  let dstW = srcW;
  let dstH = srcH;

  if (usableBitsFor(dstW, dstH) < requiredBits) {
    const scale = Math.sqrt(requiredBits / Math.max(1, usableBitsFor(srcW, srcH))) * 1.03;
    dstW = Math.ceil(srcW * scale);
    dstH = Math.ceil(srcH * scale);
    while (usableBitsFor(dstW, dstH) < requiredBits) {
      dstW += 16;
      dstH += 16;
    }
  }

  if (dstW === srcW && dstH === srcH) {
    return { rgb: rgbaToRgb(carrierRgba), width: dstW, height: dstH };
  }

  // 双线性缩放
  const out = new Uint8Array(dstW * dstH * 3);
  const xRatio = (srcW - 1) / Math.max(1, dstW - 1);
  const yRatio = (srcH - 1) / Math.max(1, dstH - 1);

  for (let y = 0; y < dstH; y++) {
    const fy = y * yRatio;
    const y0 = Math.floor(fy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < dstW; x++) {
      const fx = x * xRatio;
      const x0 = Math.floor(fx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = fx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const di = (y * dstW + x) * 3;

      for (let c = 0; c < 3; c++) {
        const top = carrierRgba[i00 + c] * (1 - wx) + carrierRgba[i10 + c] * wx;
        const bot = carrierRgba[i01 + c] * (1 - wx) + carrierRgba[i11 + c] * wx;
        out[di + c] = Math.round(top * (1 - wy) + bot * wy);
      }
    }
  }

  return { rgb: out, width: dstW, height: dstH };
}
