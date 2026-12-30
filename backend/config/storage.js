const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { publicIdFromUrl } = require('../utils/cloudinary');

function initStorage(env, cloudinary) {
  const r2Keys = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME', 'R2_PUBLIC_BASE_URL'];
  const configuredR2Keys = r2Keys.filter(key => env[key]);
  if (configuredR2Keys.length > 0 && configuredR2Keys.length !== r2Keys.length) {
    throw new Error(`R2 configuration is incomplete. Set all of: ${r2Keys.join(', ')}`);
  }

  const r2Enabled = configuredR2Keys.length === r2Keys.length;
  const r2 = r2Enabled ? new S3Client({
    region: 'auto',
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY
    }
  }) : null;

  return {
    provider: r2Enabled ? 'r2' : 'cloudinary',

    async upload(file) {
      if (!r2Enabled) {
        const result = await cloudinary.uploader.upload(file.path, {
          folder: 'studyvault', resource_type: 'auto', upload_preset: 'studyvault_public',
          use_filename: true, unique_filename: true, invalidate: true
        });
        return {
          storageProvider: 'cloudinary',
          publicId: result.public_id,
          downloadURL: result.secure_url.replace('/upload/', '/upload/fl_attachment/')
        };
      }

      const originalName = path.basename(file.originalname || 'resource.pdf');
      const safeName = originalName.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(-180) || 'resource.pdf';
      const storageKey = `papers/${crypto.randomUUID()}-${safeName}`;
      await r2.send(new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: storageKey,
        Body: fs.createReadStream(file.path),
        ContentLength: file.size,
        ContentType: file.mimetype || 'application/pdf',
        ContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(originalName)}`
      }));

      return {
        storageProvider: 'r2',
        storageKey,
        downloadURL: `${env.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${storageKey.split('/').map(encodeURIComponent).join('/')}`
      };
    },

    async destroy(paperData) {
      if (!paperData) return;
      if (paperData.storageProvider === 'r2' && paperData.storageKey) {
        if (!r2Enabled) throw new Error('R2 credentials are required to delete this file.');
        await r2.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: paperData.storageKey }));
        return;
      }

      const publicId = paperData.publicId || publicIdFromUrl(paperData.downloadURL);
      if (publicId) await cloudinary.uploader.destroy(publicId);
    }
  };
}

module.exports = { initStorage };
