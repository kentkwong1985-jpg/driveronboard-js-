export interface CompressedImageResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

const TARGET_MAX_BYTES = 980 * 1024; // Safety margin under 1 MB (1,048,576 bytes)
const DIMENSION_STEPS = [1600, 1280, 1024, 800];
const QUALITY_STEPS = [0.85, 0.74, 0.62, 0.5, 0.4];

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

async function loadImageSource(file: File): Promise<{
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('無法讀取所選圖片，請改選 JPG、PNG 或 WebP 格式相片。'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageToUnder1Mb(file: File): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('請選擇圖片檔案（JPG、PNG 或 WebP）。');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('原始相片檔案過大（超過 25 MB），請重新拍攝或選擇較小的相片。');
  }

  const { source, width, height, cleanup } = await loadImageSource(file);
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器不支援圖片壓縮，請更換瀏覽器後再試。');
    }

    let bestDataUrl = '';
    let bestBytes = Number.POSITIVE_INFINITY;
    let bestWidth = width;
    let bestHeight = height;

    for (const maxDim of DIMENSION_STEPS) {
      const scale = Math.min(1, maxDim / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      canvas.width = targetW;
      canvas.height = targetH;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(source, 0, 0, targetW, targetH);

      for (const quality of QUALITY_STEPS) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const bytes = estimateDataUrlBytes(dataUrl);
        if (bytes < bestBytes) {
          bestDataUrl = dataUrl;
          bestBytes = bytes;
          bestWidth = targetW;
          bestHeight = targetH;
        }
        if (bytes <= TARGET_MAX_BYTES) {
          return {
            dataUrl,
            originalBytes: file.size,
            compressedBytes: bytes,
            width: targetW,
            height: targetH,
          };
        }
      }
    }

    if (!bestDataUrl || bestBytes > 1024 * 1024) {
      throw new Error('相片壓縮後仍超過 1 MB，請重新拍攝或裁切後再上傳。');
    }

    return {
      dataUrl: bestDataUrl,
      originalBytes: file.size,
      compressedBytes: bestBytes,
      width: bestWidth,
      height: bestHeight,
    };
  } finally {
    cleanup();
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
