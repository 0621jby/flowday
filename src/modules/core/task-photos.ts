// Images are device data. Never put them in AppState, task drafts or sync payloads.
export type PhotoThumb = { owner: string; taskId: string; thumb: Blob };

function openPhotos() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("flowday.task-photos", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("photos");
      db.createObjectStore("thumbs", {
        keyPath: ["owner", "taskId"],
      }).createIndex("owner", "owner");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function readPhotoData<T>(
  store: string,
  lookup: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await openPhotos();
  try {
    const tx = db.transaction(store);
    const request = lookup(tx.objectStore(store));
    return await new Promise<T>((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function photoThumbs(owner: string) {
  return readPhotoData<PhotoThumb[]>("thumbs", (store) =>
    store.index("owner").getAll(owner),
  );
}

export function readPhoto(owner: string, taskId: string) {
  return readPhotoData<Blob | undefined>("photos", (store) =>
    store.get([owner, taskId]),
  );
}

export async function writePhoto(
  owner: string,
  taskId: string,
  image: { photo: Blob; thumb: Blob } | null,
) {
  const db = await openPhotos();
  try {
    // Replacing or removing a photo and its thumbnail must succeed together.
    const tx = db.transaction(["photos", "thumbs"], "readwrite");
    const photos = tx.objectStore("photos");
    const thumbs = tx.objectStore("thumbs");
    const key = [owner, taskId];
    try {
      if (image) {
        photos.put(image.photo, key);
        thumbs.put({ owner, taskId, thumb: image.thumb });
      } else {
        photos.delete(key);
        thumbs.delete(key);
      }
    } catch (error) {
      tx.abort();
      throw error;
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function jpeg(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("图片处理失败，请换一张照片。")),
      "image/jpeg",
      0.86,
    );
  });
}

export async function preparePhoto(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error("请选择不超过 12 MB 的 JPG、PNG 或 WebP 照片。");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    // Check dimensions before explicitly decoding the full bitmap.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("无法读取这张照片，请换一张。"));
      image.src = url;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 40_000_000)
      throw new Error("图片尺寸不支持，请缩小后再试。");
    await image.decode().catch(() => {
      throw new Error("无法读取这张照片，请换一张。");
    });
    const scale = Math.min(1, 1920 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("此浏览器无法处理照片。");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = await jpeg(canvas);
    const size = Math.min(width, height);
    canvas.width = canvas.height = 96;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 96, 96);
    ctx.drawImage(
      image,
      (width - size) / 2,
      (height - size) / 2,
      size,
      size,
      0,
      0,
      96,
      96,
    );
    return { photo, thumb: await jpeg(canvas) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
