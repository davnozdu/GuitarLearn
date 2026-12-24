import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import type { AppConfig } from './config.js';
import type { ServerInfo } from '../../shared/types.js';

export interface CertPaths {
  caCert: string;
  serverCert: string;
  serverKey: string;
}

export function getCertPaths(config: AppConfig): CertPaths {
  return {
    caCert: path.join(config.certsDir, 'ca.crt'),
    serverCert: path.join(config.certsDir, 'server.crt'),
    serverKey: path.join(config.certsDir, 'server.key'),
  };
}

export function hasTlsCerts(config: AppConfig): boolean {
  const paths = getCertPaths(config);
  return (
    fs.existsSync(paths.serverCert) &&
    fs.existsSync(paths.serverKey)
  );
}

export function hasCaCert(config: AppConfig): boolean {
  return fs.existsSync(getCertPaths(config).caCert);
}

/**
 * Convert PEM certificate to raw DER Buffer (needed for .cer and Apple .mobileconfig)
 */
export function pemToDerBuffer(pemText: string): Buffer {
  const b64 = pemText
    .replace(/-----BEGIN CERTIFICATE-----/g, '')
    .replace(/-----END CERTIFICATE-----/g, '')
    .replace(/\s+/g, '');
  return Buffer.from(b64, 'base64');
}

/**
 * Build a native Apple Configuration Profile (.mobileconfig) for 1-click CA install on iOS & macOS
 */
export function buildAppleMobileConfig(pemText: string): string {
  const derB64 = pemToDerBuffer(pemText).toString('base64');
  // Wrap base64 at 76 chars for clean plist formatting
  const wrapped = derB64.replace(/(.{76})/g, '$1\n        ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadCertificateFileName</key>
      <string>guitarlearn-ca.cer</string>
      <key>PayloadContent</key>
      <data>
        ${wrapped}
      </data>
      <key>PayloadDescription</key>
      <string>Локальный корневой сертификат для работы микрофона GuitarLearn по HTTPS в домашней сети.</string>
      <key>PayloadDisplayName</key>
      <string>GuitarLearn Local CA</string>
      <key>PayloadIdentifier</key>
      <string>local.guitarlearn.ca.cert</string>
      <key>PayloadType</key>
      <string>com.apple.security.root</string>
      <key>PayloadUUID</key>
      <string>7B6E8C14-2F49-4D89-9E51-3E7A114B9001</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Устанавливает доверенный локальный сертификат GuitarLearn для доступа к микрофону по HTTPS.</string>
  <key>PayloadDisplayName</key>
  <string>GuitarLearn Local HTTPS</string>
  <key>PayloadIdentifier</key>
  <string>local.guitarlearn.profile</string>
  <key>PayloadOrganization</key>
  <string>GuitarLearn</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>7B6E8C14-2F49-4D89-9E51-3E7A114B9000</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

export async function getServerInfo(config: AppConfig, requestHost?: string): Promise<ServerInfo> {
  const host = extractHost(requestHost) || config.serverHost || 'localhost';
  const httpsUrl = config.httpsPort === 443
    ? `https://${host}`
    : `https://${host}:${config.httpsPort}`;

  let qrDataUrl: string | undefined;
  try {
    qrDataUrl = await QRCode.toDataURL(httpsUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    qrDataUrl = undefined;
  }

  return {
    version: config.version,
    tlsEnabled: config.enableTls && hasTlsCerts(config),
    httpPort: config.httpPort,
    httpsPort: config.httpsPort,
    serverHost: host,
    httpsUrl,
    caCertAvailable: hasCaCert(config),
    caCertUrl: '/certs/guitarlearn-ca.crt',
    qrDataUrl,
  };
}

function extractHost(hostHeader?: string): string | null {
  if (!hostHeader) return null;
  // Handle IPv6 or host:port
  const trimmed = hostHeader.trim();
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    return end > 0 ? trimmed.slice(0, end + 1) : trimmed;
  }
  return trimmed.split(':')[0] || null;
}

export function renderCertSetupHtml(info: ServerInfo): string {
  const qrImg = info.qrDataUrl
    ? `<img src="${info.qrDataUrl}" alt="QR HTTPS" style="width:180px;height:180px;border-radius:12px;border:1px solid #334155;background:#fff;padding:6px;" />`
    : '';

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GuitarLearn — Подключение устройства (HTTPS)</title>
  <style>
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#0b1120; color:#e2e8f0; line-height:1.55; }
    .wrap { max-width: 720px; margin: 0 auto; padding: 28px 18px 48px; }
    .card { background:#111827; border:1px solid #1f2937; border-radius:16px; padding:22px; margin-bottom:18px; }
    h1 { margin:0 0 8px; font-size: 26px; color:#f8fafc; }
    h2 { margin:0 0 10px; font-size: 18px; color:#38bdf8; }
    p { margin:0 0 12px; color:#cbd5e1; }
    .btn { display:inline-block; padding:12px 18px; border-radius:10px; text-decoration:none; font-weight:600; margin-right:10px; margin-top:8px; }
    .btn-primary { background:#10b981; color:#052e16; }
    .btn-secondary { background:#0ea5e9; color:#082f49; }
    .steps { padding-left: 20px; margin: 8px 0; color:#cbd5e1; }
    .steps li { margin-bottom: 6px; }
    code { background:#1e293b; padding:2px 6px; border-radius:6px; color:#7dd3fc; font-size:0.92em; }
    .grid { display:flex; gap:20px; flex-wrap:wrap; align-items:center; justify-content:space-between; }
    .badge { display:inline-block; background:#1e293b; color:#34d399; font-size:12px; padding:4px 10px; border-radius:999px; margin-bottom:10px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="badge">Локальная сеть • Авто-HTTPS</div>
      <h1>🎸 GuitarLearn — Подключение микрофона</h1>
      <p>Браузеры на телефоне и ПК разрешают доступ к микрофону и USB-гитаре по локальной сети только по доверенному <strong>HTTPS</strong>. Установите локальный сертификат один раз (занимает ~1 минуту), и тренажёр будет работать без предупреждений.</p>
      <div class="grid">
        <div>
          ${
            info.caCertAvailable
              ? `<a class="btn btn-primary" href="/certs/guitarlearn-ca.mobileconfig">🍏 Профиль для iPhone / iPad / Mac</a>
                 <a class="btn btn-secondary" href="${info.caCertUrl}">🤖 Сертификат для Android / Windows (.crt)</a>`
              : '<p><em>Корневой сертификат ещё не сгенерирован (ENABLE_TLS=false).</em></p>'
          }
          <a class="btn" style="background:#1e293b;color:#f8fafc;border:1px solid #334155;" href="${info.httpsUrl}">Открыть тренажёр (HTTPS) →</a>
        </div>
        ${qrImg}
      </div>
      <p style="margin-top:12px;font-size:13px;color:#94a3b8;">Адрес тренажёра: <code>${info.httpsUrl}</code></p>
    </div>

    <div class="card">
      <h2>📱 iPhone / iPad (iOS Safari)</h2>
      <ol class="steps">
        <li>Нажмите зелёную кнопку <strong>«🍏 Профиль для iPhone / iPad / Mac»</strong> и выберите <em>Разрешить</em>.</li>
        <li>Откройте <strong>Настройки → Профиль загружен → Установить</strong>.</li>
        <li><strong>Важно:</strong> перейдите в <strong>Настройки → Основные → Об этом устройстве → Доверие сертификатам</strong> и включите переключатель для <code>GuitarLearn Local CA</code>.</li>
        <li>Откройте <code>${info.httpsUrl}</code> в Safari и нажмите «Поделиться → На экран Домой» для режима приложения.</li>
      </ol>
    </div>

    <div class="card">
      <h2>🤖 Android (Chrome)</h2>
      <ol class="steps">
        <li>Нажмите синюю кнопку <strong>«🤖 Сертификат для Android / Windows (.crt)»</strong> (если не откроется — попробуйте <a href="/certs/guitarlearn-ca.cer" style="color:#7dd3fc;">бинарный формат .cer</a>).</li>
        <li>Откройте <strong>Настройки → Безопасность → Шифрование и учётные данные → Установить сертификат → Сертификат ЦС</strong>.</li>
        <li>Выберите скачанный файл и подтвердите установку.</li>
        <li>Откройте <code>${info.httpsUrl}</code> в Chrome.</li>
      </ol>
    </div>

    <div class="card">
      <h2>💻 macOS / Windows</h2>
      <ol class="steps">
        <li><strong>macOS (проще всего):</strong> нажмите <strong>«🍏 Профиль для iPhone / iPad / Mac»</strong> → откройте <strong>Системные настройки → Профили → Установить</strong>. Затем в «Связке ключей» откройте <code>GuitarLearn Local CA</code> → <em>Доверие → Всегда доверять</em>.</li>
        <li><strong>Windows:</strong> скачайте <code>.crt</code> (или <a href="/certs/guitarlearn-ca.cer" style="color:#7dd3fc;"><code>.cer</code></a>) → дважды кликните → <em>Установить сертификат → Локальный компьютер → Доверенные корневые центры сертификации</em>.</li>
      </ol>
    </div>
  </div>
</body>
</html>`;
}
