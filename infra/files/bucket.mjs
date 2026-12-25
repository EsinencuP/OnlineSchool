// Creates the private bucket once. Runs inside the API image, see docker-compose.files.yml.
import { createRequire } from 'node:module';
const require = createRequire('/workspace/apps/api/package.json');
const { CreateBucketCommand, HeadBucketCommand, S3Client } = require('@aws-sdk/client-s3');

const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY,
  },
});
const Bucket = process.env.S3_BUCKET;
try {
  await client.send(new HeadBucketCommand({ Bucket }));
  console.log('FILES_BUCKET_READY');
} catch (error) {
  if (error?.$metadata?.httpStatusCode !== 404) {
    console.error('FILES_STORAGE_UNAVAILABLE');
    process.exit(1);
  }
  await client.send(new CreateBucketCommand({ Bucket }));
  console.log('FILES_BUCKET_CREATED');
}
