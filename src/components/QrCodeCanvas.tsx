import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeImageProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeImage({ value, size = 200, className = '' }: QrCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`animate-pulse rounded-xl bg-slate-100 ${className}`}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt="QR Code"
      width={size}
      height={size}
      className={`rounded-lg ${className}`}
    />
  );
}

/**
 * Generates a clean high-resolution downloadable PNG poster card with QR code, title, subtitle & footer.
 */
export async function downloadQrPosterPng(opts: {
  url: string;
  badge: string;
  title: string;
  subtitle: string;
  footer: string;
  accentColor?: string;
  filename: string;
}): Promise<void> {
  const width = 900;
  const height = 1160;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const accent = opts.accentColor || '#2563EB';

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Top accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, 24);

  // Subtle card frame
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 56, width - 72, height - 92);

  // Badge pill
  ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  const badgeText = opts.badge;
  const badgeW = ctx.measureText(badgeText).width + 56;
  const badgeX = (width - badgeW) / 2;
  ctx.fillStyle = accent + '18';
  roundRect(ctx, badgeX, 110, badgeW, 56, 28);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, width / 2, 148);

  // Title
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 54px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(opts.title, width / 2, 240);

  // Subtitle
  ctx.fillStyle = '#64748B';
  ctx.font = '28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(opts.subtitle, width / 2, 296);

  // QR Container
  const qrSize = 520;
  const qrX = (width - qrSize) / 2;
  const qrY = 350;
  ctx.fillStyle = '#F8FAFC';
  roundRect(ctx, qrX - 28, qrY - 28, qrSize + 56, qrSize + 56, 32);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  const qrDataUrl = await QRCode.toDataURL(opts.url, {
    width: qrSize * 2,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = reject;
    img.src = qrDataUrl;
  });
  ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

  // Instruction text
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 30px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('请使用微信或手机相机扫一扫', width / 2, 970);

  // Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(opts.footer, width / 2, 1025);

  // URL preview
  ctx.fillStyle = '#94A3B8';
  ctx.font = '20px Consolas, monospace';
  const shortUrl = opts.url.length > 58 ? opts.url.slice(0, 55) + '...' : opts.url;
  ctx.fillText(shortUrl, width / 2, 1072);

  const link = document.createElement('a');
  link.download = opts.filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
