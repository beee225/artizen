import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { h, HttpError } from '../http.js';
cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 }, fileFilter: (_q, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)) });
/** Router factory: customer photos and admin product images go to different Cloudinary folders. */
export const uploads = (folder: string) => {
  const r = Router();
  r.post('/', up.single('file'), h(async (q, s) => {
    if (!process.env.CLOUDINARY_CLOUD_NAME) throw new HttpError(503, 'Image storage not configured');
    if (!q.file) throw new HttpError(400, 'Attach a JPG, PNG or WebP image (max 8 MB)');
    const res: any = await new Promise((ok, no) => cloudinary.uploader.upload_stream({ folder, resource_type: 'image' }, (e, r) => e ? no(e) : ok(r)).end(q.file.buffer));
    s.status(201).json({ url: res.secure_url, publicId: res.public_id });
  }));
  return r;
};
