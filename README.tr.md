# ls-exit

> **Lemon Squeezy 31 Mart 2027'de ödeme işlemeyi tamamen durduruyor.**  
> `ls-exit`, kod tabanınızdaki tüm Lemon Squeezy bağımlılıklarını tarayan, geçiş sürecinde çift-sağlayıcı (dual-run) çalıştırmanıza yardım eden ve eski lisans anahtarlarını kapanıştan sonra da doğrulamaya devam eden sıfır-bağımlılıklı açık kaynak (MIT) araç setidir.

🇬🇧 [English README](./README.md)

## Neden `ls-exit`?

- Lemon Squeezy **16 Kasım 2026**'da yeni mağaza kayıtlarını kapattı ve **31 Mart 2027**'de (uzatma olmadan) ödeme işlemeyi durduracak.
- Önerilen Stripe Managed Payments **Türkiye'yi desteklenen ülkeler listesinde bulundurmuyor** ve hizmet satışlarını, lisans anahtarlarını, PayPal'ı ve affiliate sistemini kapsamıyor.
- Güvenli geçiş için koddaki tüm checkout linklerini, `lemon.js` overlay'lerini, `X-Signature` webhook doğrulamalarını, SDK çağrılarını ve `/v1/licenses/*` uç noktalarını bulmak; ardından geçiş süresince iki sağlayıcıyı paralel çalıştırmak gerekir.

## Neler İçerir?

1. **Çok Dilli CLI Tarayıcı (`npx ls-exit scan .`)**
   - **JS/TS, Python, PHP, C#/.NET, Ruby, HTML/Vue/Svelte/Astro ve `.env`/config dosyalarını** tarar.
   - Lisans anahtarı çağrılarını (`CRITICAL`), webhook olay adlarını ve `X-Signature` / `X-Event-Name` kontrollerini, `api.lemonsqueezy.com/v1` isteklerini, SDK import'larını, `lemon.js` script'lerini, sabit checkout/billing URL'lerini ve `LEMONSQUEEZY_*` ortam değişkenlerini raporlar.
   - `dosya:satır`, tahmini efor (saat) ve hedef sağlayıcıya (`polar`, `paddle`, `creem`, `dodo`, `generic`) özel göç ipuçlarıyla **Markdown** veya **JSON** çıktı üretir.
2. **Artifact Tarayıcı (`npx ls-exit scan-artifacts ./dist`)**
   - **Electron `.asar` arşivleri, Java `.jar`/`.war`/`.ear`, `.zip`/`.nupkg` paketleri ve `.dll`/`.exe` binary dosyalarını** aynı Lemon Squeezy göstergeleri için tarar.
   - **ASCII + UTF-16LE** kodlamasıyla binary dosyalardan string çıkarır (.NET string literallerini yakalar).
   - **İç içe arşivleri** destekler (örn. `.jar` içeren bir `.zip`).
   - Artifact yolu, arşiv içindeki iç yol, eşleşen gösterge ve bağlam snippet'i raporlar.
3. **Git Tag Tarayıcı (`npx ls-exit scan . --tags`)**
   - **Git tag'lerini/release'lerini** tarayarak hangi dağıtılmış sürümlerin Lemon Squeezy entegrasyonu içerdiğini tespit eder.
   - Pattern filtrelemeyi destekler (örn. sadece v1.x release'lerini taramak için `--tags 'v1.*'`).
   - Tag başına özet, hangi release'lerin 31 Mart 2027'den sonra bozulacağını gösterir.
4. **GitHub Action (`action.yml`)**
   - CI/CD içinde çalışır, Job Summary'ye rapor yazar ve isteğe bağlı olarak `--fail-on critical` ile PR'ları kontrol eder.
5. **Sağlayıcıdan Bağımsız TypeScript Billing Adapter (`src/adapter/`)**
   - `BillingProvider` arayüzü ve `PolarBillingProvider` (Standard Webhooks `webhook-id`/`webhook-timestamp`/`webhook-signature` HMAC-SHA256 doğrulaması + Checkout ve Customer Portal API).
   - `DualProviderRouter`: Yeni satışları Polar'a yönlendirirken, mevcut Lemon Squeezy abonelerinin `X-Signature` webhook'larını ve müşteri portalı linklerini kesintisiz yönetir.
6. **Eski Lisans Anahtarı Uyumluluk Sunucusu (`LegacyLicenseCompatService`)**
   - Lemon Squeezy'nin `POST /v1/licenses/validate`, `/activate` ve `/deactivate` JSON formatıyla birebir uyumlu endpoint sağlar.
   - Lemon Squeezy'den dışa aktarılan lisans anahtarlarını (JSON/CSV) yükler ve yeni anahtarlar için opsiyonel olarak Polar'a (`/v1/customer-portal/license-keys/validate`) yönlendirir — böylece kullanıcı cihazlarındaki masaüstü uygulama ve eklentiler 31 Mart 2027 sonrası bozulmaz.

## Hızlı Başlangıç

```bash
# Projeyi tara ve Polar'a göre Markdown raporu üret
npx ls-exit scan . --target polar

# JSON rapor üret ve kritik bulgu varsa exit code 1 döndür
npx ls-exit scan . --format json --out ls-exit-report.json --fail-on critical

# Build artifact'larını tara (Electron .asar, Java .jar, .NET .dll/.exe, .zip paketleri)
npx ls-exit scan-artifacts ./dist --target polar

# Git tag'lerini tarayarak hangi release'lerin Lemon Squeezy entegrasyonu içerdiğini gör
npx ls-exit scan . --tags

# Sadece v1.x release tag'lerini tara
npx ls-exit scan . --tags 'v1.*' --format json --out tagged-releases.json
```

### Kaynaktan çalıştırma ve testler

```bash
npm install
npm test
node dist/src/cli.js scan ./fixtures/nextjs-saas --target polar
node dist/src/cli.js scan-artifacts ./fixtures/artifacts
node dist/src/cli.js scan . --tags
```

### Örnek Next.js App Router rotaları

[`examples/nextjs-app-router/`](./examples/nextjs-app-router/) klasöründe webhook ve lisans doğrulama route örnekleri yer alır.

## Artifact ve Tag Tarayıcı Sınırlamaları

Artifact tarayıcı (`scan-artifacts`) ve release tag tarayıcı (`--tags`), dağıtılmış build'lerdeki Lemon Squeezy kullanımını yakalamaya yardımcı olur ancak bazı doğal sınırlamaları vardır:

- **Obfuscate/minify edilmiş kod**: String obfuscation, isim değiştiren minification veya şifrelenmiş payload'lar Lemon Squeezy göstergelerini gizleyebilir.
- **Paketlenmiş/bundle edilmiş executable'lar**: PyInstaller, pkg veya .NET single-file publish gibi araçlar gömülü kaynakları sıkıştırabilir veya şifreleyebilir.
- **Symbol'süz native binary'ler**: Debug symbol'ü olmayan derlenmiş native kod (C/C++/Rust/Go) okunabilir string literal'leri içermeyebilir.
- **Dinamik string oluşturma**: URL veya anahtarları runtime'da oluşturan kod (örn. `"api." + "lemonsqueezy" + ".com"`) statik taramadan kaçar.

### ⚠️ Kritik: Dağıtılmış Binary'ler Son Tarihten Sonra Yamanamaz

**Dağıtılmış binary'lerdeki hard-coded Lemon Squeezy endpoint'leri 31 Mart 2027'den sonra yönlendirilemez.** Sunucuyu kontrol ettiğiniz web uygulamalarının aksine, kullanıcı cihazlarına kurulmuş masaüstü uygulamalar, CLI araçları, Electron uygulamaları ve eklentiler artık çalışmayan `api.lemonsqueezy.com` endpoint'lerini çağırmaya devam edecektir.

**Son tarihten önce:**
1. Lisans doğrulamasını **kendi domain'inize** veya uyumluluk sunucunuza yönlendiren bir güncelleme yayınlayın.
2. Eski lisans anahtarı doğrulamasını yönetmek için `LegacyLicenseCompatService`'i (bu araç setinde dahil) kullanın.
3. Eski sürüm kullanıcılarını, lisansları doğrulamaya devam etmek için güncelleme yapmaları gerektiği konusunda bilgilendirin.

## Profesyonel göç desteği

**Aykut Mayalı** (İstanbul, TR/EN) tarafından geliştirilmiştir. Sabit fiyatlı kod denetimi, çift-sağlayıcı geçiş ve lisans uyumluluk kurulumu için: [aykutmayali.github.io/launch-audit](https://aykutmayali.github.io/launch-audit/).

## Lisans

MIT © 2026 Aykut Mayali
