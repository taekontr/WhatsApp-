/**
 * guncelle.mjs testleri — gerçek GitHub'a gitmeden, sahte API sunucusuyla.
 * Çalıştır: node test-guncelle.mjs
 */
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BURASI = fileURLToPath(new URL('.', import.meta.url));

/* Node gömülü yükleyiciyle başlatıldıysa process.execPath yükleyiciyi gösterir;
   çocuk süreçte gerçek ikiliyi kullan. */
const NODE = (() => {
    if (process.env.BENGI_NODE && existsSync(process.env.BENGI_NODE)) return process.env.BENGI_NODE;
    if (/ld-(linux|musl)/i.test(String(process.execPath || ''))) {
        const aday = join(BURASI, 'node', 'bin', 'node');
        if (existsSync(aday)) return aday;
    }
    return process.execPath;
})();
let gecen = 0;
const d = (gercek, beklenen, ad) => {
    gecen++;
    const a = JSON.stringify(gercek), b = JSON.stringify(beklenen);
    if (a !== b) { console.error(`HATA [${ad}]: ${a} != ${b}`); process.exitCode = 1; }
};

const SHA = 'a'.repeat(40);
const ISTENEN = [];

/* Sahte GitHub: /repos/x/y/commits/main ve /repos/x/y/contents/<ad>?ref=<sha> */
const dosyalar = {
    'bot.js': "console.log('yeni surum');\n",
    'package.json': JSON.stringify({ name: 'bengi-whatsapp-bot', version: '9.9.9' }, null, 2) + '\n',
    'README.md': '# yeni readme\n',
    'package-lock.json': JSON.stringify({ name: 'bengi-whatsapp-bot', version: '9.9.9', packages: { '': { version: '9.9.9' } } }, null, 2) + '\n',
    // package-lock bilerek yok: npm adımı tetiklenmesin
};
let botJs = dosyalar['bot.js'];
const sunucu = createServer((istek, yanit) => {
    const yol = decodeURIComponent(istek.url.split('?')[0]);
    ISTENEN.push(yol);
    const json = (kod, veri) => { yanit.writeHead(kod, { 'Content-Type': 'application/json' }); yanit.end(JSON.stringify(veri)); };

    if (yol === '/x/y/commits/main.atom') {
        yanit.writeHead(200, { 'Content-Type': 'application/atom+xml' });
        return yanit.end(`<?xml version="1.0"?><feed><entry><id>tag:github.com,2008:Grit::Commit/${SHA}</id><title>test commit</title></entry></feed>`);
    }
    if (yol === '/repos/x/y/commits/main') {
        return json(200, { sha: SHA, commit: { message: 'test commit' } });
    }
    /* Dosyalar artık ham sunucudan: /ham/<depo>/<sha>/<ad> */
    const m = yol.match(/^\/ham\/x\/y\/[0-9a-f]+\/(.+)$/);
    if (m) {
        const ad = m[1];
        let icerik = dosyalar[ad];
        if (ad === 'bot.js') icerik = botJs;
        if (icerik === undefined) {
            yanit.writeHead(404, { 'Content-Type': 'text/plain' });
            return yanit.end('404: Not Found');
        }
        yanit.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        return yanit.end(icerik);
    }
    return json(404, { message: 'Not Found' });
});

await new Promise((r) => sunucu.listen(0, '127.0.0.1', r));
const adres = `http://127.0.0.1:${sunucu.address().port}`;

/** Bot klasörünü hazırla: guncelle.mjs + eski dosyalar + dokunulmaması gerekenler. */
async function hazirla() {
    const kok = await mkdtemp(join(tmpdir(), 'bengi-guncelle-'));
    await copyFile(join(BURASI, 'guncelle.mjs'), join(kok, 'guncelle.mjs'));
    await writeFile(join(kok, 'bot.js'), "console.log('eski surum');\n");
    await writeFile(join(kok, 'package.json'), JSON.stringify({ name: 'bengi-whatsapp-bot', version: '2.0.0', type: 'module' }));
    await writeFile(join(kok, '.env'), 'SITE_ANAHTARI=bwb_gizli\n');
    await mkdir(join(kok, 'veri'));
    await mkdir(join(kok, 'node_modules')); // kurulu sayılsın: sürüm bump'ı npm ci tetiklemesin
    await writeFile(join(kok, 'veri', 'bot.log'), 'eski log\n');
    return kok;
}

/**
 * Çocuk süreci ASENKRON çalıştır: sahte sunucu aynı süreçte olduğu için spawnSync
 * olay döngüsünü kilitler ve sunucu cevap veremez (test kilitlenir).
 */
function calistir(kok, ek = {}) {
    return new Promise((cozum) => {
        const p = spawn(NODE, [join(kok, 'guncelle.mjs')], {
            cwd: kok,
            env: {
                ...process.env,
                GITHUB_API: adres,
                GITHUB_HAM: adres + '/ham',
                GITHUB_WEB: adres,
                GITHUB_DEPO: 'x/y',
                GITHUB_DAL: 'main',
                GITHUB_JETON: 'test',
                ...ek,
            },
        });
        let cikti = '', hata = '';
        p.stdout.on('data', (x) => { cikti += x; });
        p.stderr.on('data', (x) => { hata += x; });
        p.on('close', (kod) => cozum({ status: kod, stdout: cikti, stderr: hata }));
    });
}

/* 1. Güncelleme: bot.js ve package.json yenilenir, .env ve veri/ dokunulmaz */
{
    const kok = await hazirla();
    ISTENEN.length = 0;
    const r = await calistir(kok);
    d(r.status, 0, 'çıkış 0');
    d((await readFile(join(kok, 'bot.js'), 'utf8')).includes('yeni surum'), true, 'bot.js güncellendi');
    d(JSON.parse(await readFile(join(kok, 'package.json'), 'utf8')).version, '9.9.9', 'package.json güncellendi');
    d(await readFile(join(kok, '.env'), 'utf8'), 'SITE_ANAHTARI=bwb_gizli\n', '.env korundu');
    d(await readFile(join(kok, 'veri', 'bot.log'), 'utf8'), 'eski log\n', 'veri/ korundu');
    const durum = JSON.parse(await readFile(join(kok, '.guncelle.json'), 'utf8'));
    d(durum.sha, SHA, 'durum dosyası yazıldı');
    d(ISTENEN.some((y) => y.includes('/ham/x/y/') && y.endsWith('/bot.js')), true, 'bot.js ham sunucudan istendi');
    d(ISTENEN.some((y) => y.includes('/contents/')), false, 'API contents kullanılmadı');
    d(ISTENEN.some((y) => y.endsWith('.atom')), true, 'commit atom akışından alındı');
    d(ISTENEN.some((y) => y === '/repos/x/y/commits/main'), false, 'REST commit API kullanılmadı');
    d(r.stdout.includes('bağımlılıklar kuruluyor') || r.stdout.includes('Bağımlılıklar değişti'), false, 'sürüm değişti, npm ci yok');

    /* 2. Aynı commit: hiçbir dosya istenmez */
    ISTENEN.length = 0;
    const r2 = await calistir(kok);
    d(r2.status, 0, 'ikinci çalıştırma 0');
    d(r2.stdout.includes('Güncel'), true, 'güncel mesajı');
    d(ISTENEN.filter((y) => y.includes('/ham/') || y.includes('/contents/')).length, 0, 'içerik isteği yok');

    /* 3. Bozuk sözdizimi: dosyalar geri alınır */
    botJs = 'export const x = ;\n';
    await writeFile(join(kok, '.guncelle.json'), JSON.stringify({ sha: 'b'.repeat(40) }));
    const r3 = await calistir(kok);
    d(r3.status, 1, 'bozuk dosyada çıkış 1');
    d((await readFile(join(kok, 'bot.js'), 'utf8')).includes('yeni surum'), true, 'bozuk bot.js geri alındı');
    d(r3.stdout.includes('geri alındı'), true, 'geri alma mesajı');
    botJs = dosyalar['bot.js'];

    await rm(kok, { recursive: true, force: true });
}

/* 4. Depo/dosya 404: hata değil, atlanır */
{
    const kok = await hazirla();
    ISTENEN.length = 0;
    const r = await calistir(kok);
    d(r.status, 0, '404 dosyalarla çıkış 0');
    d(r.stdout.includes('atlandı'), true, 'atlanan dosya mesajı');
    await rm(kok, { recursive: true, force: true });
}

/* 5. Jeton yok + özel depo (404): anlaşılır hata */
{
    const kok = await hazirla();
    const r = await calistir(kok, { GITHUB_DEPO: 'x/yok', GITHUB_JETON: '' });
    d(r.status, 1, '404 çıkış 1');
    d(r.stdout.includes('404'), true, '404 mesajı');
    await rm(kok, { recursive: true, force: true });
}

/* 6. komutKur: kutuphane varsa alt süreçler YÜKLEYİCİ ile başlatılır (chroot şartı) */
{
    const { komutKur } = await import('./guncelle.mjs');
    const k = await mkdtemp(join(tmpdir(), 'bengi-komutkur-'));
    const bin = join(k, 'node');
    const loader = join(k, 'ld-linux-x86-64.so.2');
    await writeFile(bin, 'x');
    await writeFile(loader, 'x');
    const kt = k;

    const kutuphaneVar = komutKur(bin, loader, kt, ['--check']);
    d(kutuphaneVar.komut, loader, 'yükleyici kullanıldı');
    d(kutuphaneVar.args, ['--library-path', kt, bin, '--check'], 'yükleyici argümanları');

    const kutuphaneYok = komutKur(bin, join(k, 'yok.so'), kt, ['--check']);
    d(kutuphaneYok.komut, bin, 'yükleyici yoksa doğrudan node');
    d(kutuphaneYok.args, ['--check'], 'doğrudan node argümanları');

    await rm(k, { recursive: true, force: true });
}

sunucu.close();
console.log(`${gecen} test geçti`);
