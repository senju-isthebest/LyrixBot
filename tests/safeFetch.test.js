const http = require('http');
const { fetchRemoteImage, isPrivateIp, sniffImageMime } = require('../utils/safeFetch');

const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

describe('safeFetch — فحص نطاقات IP الداخلية (وحدة، بلا شبكة)', () => {
  test('يرفض عناوين loopback/private/link-local/metadata السحابية المعروفة', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.0.0.5')).toBe(true);
    expect(isPrivateIp('172.16.5.1')).toBe(true);
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true); // AWS/GCP metadata
    expect(isPrivateIp('100.64.0.1')).toBe(true); // CGNAT
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('::ffff:169.254.169.254')).toBe(true); // IPv4-mapped
  });

  test('يسمح بعناوين IPv4/IPv6 عامة عادية', () => {
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('1.1.1.1')).toBe(false);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('safeFetch — فحص magic bytes (وحدة، بلا شبكة)', () => {
  test('يتعرّف على PNG/JPEG/GIF/WEBP الحقيقية', () => {
    expect(sniffImageMime(VALID_PNG)).toBe('image/png');
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageMime(Buffer.from('GIF89a'))).toBe('image/gif');
    expect(sniffImageMime(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]))).toBe('image/webp');
  });

  test('يرفض ملفات ليست صوراً فعلياً حتى لو Content-Type يدّعي غير ذلك', () => {
    expect(sniffImageMime(Buffer.from('<html><body>not an image</body></html>'))).toBeNull();
    expect(sniffImageMime(Buffer.from('#!/bin/sh\necho hi'))).toBeNull();
  });
});

describe('safeFetch — fetchRemoteImage (تكامل، خوادم HTTP محلية حقيقية)', () => {
  test('ينجح لصورة PNG صالحة عادية', async () => {
    const { close, port } = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(VALID_PNG);
    });
    try {
      const result = await fetchRemoteImage(`http://127.0.0.1:${port}/avatar.png`, { maxBytes: 1024 * 1024, testAllowlistIps: ['127.0.0.1'] });
      expect(result.contentType).toBe('image/png');
      expect(result.buffer.equals(VALID_PNG)).toBe(true);
    } finally {
      await close();
    }
  });

  test('يرفض روابط ليست http/https', async () => {
    await expect(fetchRemoteImage('ftp://example.com/x.png')).rejects.toThrow('http:// أو https://');
    await expect(fetchRemoteImage('file:///etc/passwd')).rejects.toThrow('http:// أو https://');
  });

  test('يرفض روابط تحتوي بيانات اعتماد بالرابط', async () => {
    await expect(fetchRemoteImage('http://user:pass@127.0.0.1/x.png')).rejects.toThrow('بيانات اعتماد');
  });

  test('SSRF: يرفض IP حرفي داخلي بالرابط (لا يتصل أصلاً)', async () => {
    await expect(fetchRemoteImage('http://127.0.0.1:1/x.png')).rejects.toThrow('عنوان شبكة داخلي');
    await expect(fetchRemoteImage('http://169.254.169.254/latest/meta-data/')).rejects.toThrow('عنوان شبكة داخلي');
  });

  test('SSRF: يرفض اسم نطاق يحلّ إلى عنوان داخلي (خطاف lookup وقت الاتصال)', async () => {
    await expect(fetchRemoteImage('http://localhost:54329/x.png')).rejects.toThrow('عنوان شبكة داخلي');
  });

  test('يفرض حد الحجم أثناء البث (لا يخزّن جسماً ضخماً كاملاً بالذاكرة)', async () => {
    const { close, port } = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      const chunk = Buffer.alloc(64 * 1024, 1);
      let sent = 0;
      const iv = setInterval(() => {
        if (sent > 5 * 1024 * 1024 || res.destroyed) { clearInterval(iv); try { res.end(); } catch {} return; }
        res.write(chunk);
        sent += chunk.length;
      }, 2);
      res.on('close', () => clearInterval(iv));
    });
    try {
      await expect(fetchRemoteImage(`http://127.0.0.1:${port}/huge.png`, { maxBytes: 256 * 1024, testAllowlistIps: ['127.0.0.1'] }))
        .rejects.toThrow('أكبر من الحد المسموح');
    } finally {
      await close();
    }
  }, 10000);

  test('يفرض حد الحجم فوراً من Content-Length لو مصرّح به مسبقاً', async () => {
    const { close, port } = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(50 * 1024 * 1024) });
      res.end(VALID_PNG);
    });
    try {
      await expect(fetchRemoteImage(`http://127.0.0.1:${port}/huge.png`, { maxBytes: 10 * 1024 * 1024, testAllowlistIps: ['127.0.0.1'] }))
        .rejects.toThrow('أكبر من الحد المسموح');
    } finally {
      await close();
    }
  });

  test('يفرض مهلة زمنية على خادم بطيء/معلّق', async () => {
    const { close, port } = await startServer((req, res) => {
    });
    try {
      await expect(fetchRemoteImage(`http://127.0.0.1:${port}/slow.png`, { timeoutMs: 300, testAllowlistIps: ['127.0.0.1'] }))
        .rejects.toThrow('انتهت مهلة');
    } finally {
      await close();
    }
  }, 10000);

  test('يرفض الملف لو المحتوى الفعلي ليس صورة رغم ادّعاء Content-Type', async () => {
    const { close, port } = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end('<script>not really a png</script>');
    });
    try {
      await expect(fetchRemoteImage(`http://127.0.0.1:${port}/fake.png`, { testAllowlistIps: ['127.0.0.1'] })).rejects.toThrow('ليس صورة مدعومة');
    } finally {
      await close();
    }
  });

  test('يتبع تحويلات (redirects) ضمن الحد المسموح ويعيد فحص كل قفزة', async () => {
    const target = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(VALID_PNG);
    });
    const redirector = await startServer((req, res) => {
      res.writeHead(302, { Location: `http://127.0.0.1:${target.port}/final.png` });
      res.end();
    });
    try {
      const result = await fetchRemoteImage(`http://127.0.0.1:${redirector.port}/start.png`, { maxRedirects: 3, testAllowlistIps: ['127.0.0.1'] });
      expect(result.contentType).toBe('image/png');
    } finally {
      await redirector.close();
      await target.close();
    }
  });

  test('يرفض التحويل نحو عنوان داخلي حتى لو الرابط الأول كان عاماً/محلياً مسموحاً', async () => {
    const redirector = await startServer((req, res) => {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    });
    try {
      await expect(fetchRemoteImage(`http://127.0.0.1:${redirector.port}/start.png`, { testAllowlistIps: ['127.0.0.1'] }))
        .rejects.toThrow('عنوان شبكة داخلي');
    } finally {
      await redirector.close();
    }
  });

  test('يرفض بعد تجاوز عدد التحويلات المسموح', async () => {
    let capturedPort;
    const server = await startServer((req, res) => {
      res.writeHead(302, { Location: `http://127.0.0.1:${capturedPort}/next` });
      res.end();
    });
    capturedPort = server.port;
    try {
      await expect(fetchRemoteImage(`http://127.0.0.1:${server.port}/start`, { maxRedirects: 2, testAllowlistIps: ['127.0.0.1'] }))
        .rejects.toThrow('تحويلات');
    } finally {
      await server.close();
    }
  });
});
