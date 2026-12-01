// Mẫu adapter. Sao chép thành tên không bắt đầu bằng "_" (vd. my-provider.ts) để server nạp.
import { ProviderError, type ProviderAdapter } from '../../types.ts';
import { httpJson } from '../errors.ts';

const provider: ProviderAdapter = {
  id: 'my-provider',
  label: 'Nhà cung cấp của tôi',
  needsCredential: true,
  models: [
    { id: 'my-image-model', label: 'Ảnh', kind: 'image', aspectRatios: ['1:1', '16:9', '9:16'], maxRefs: 4 },
    { id: 'my-video-model', label: 'Video', kind: 'video', aspectRatios: ['16:9', '9:16'], durations: [5, 10], supportsFirstFrame: true },
  ],
  async generate(req, ctx) {
    ctx.log(`gửi ${req.kind} tới ${req.model}`);
    const res = await httpJson<{ images?: string[] }>('https://example.invalid/v1/generate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ctx.credential}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: req.model, prompt: req.prompt, aspect_ratio: req.params.aspectRatio }),
      signal: ctx.signal,
    });
    if (!res.images?.length) throw new ProviderError('transient', 'không có kết quả');
    return res.images.map((b64) => ({ data: Buffer.from(b64, 'base64'), mimeType: 'image/png' }));
  },
};

export default provider;
