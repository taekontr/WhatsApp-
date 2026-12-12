#!/usr/bin/env node
/**
 * guncelle.mjs — botu GitHub'dan günceller. Bağımlılık yok, chroot'ta çalışır.
 *
 * Neden ayrı betik: sunucuda git/curl/tar yok (Plesk görev kabuğu chroot). Ama Node var;
 * GitHub API'sinden dosyaları base64 olarak indirip yerine yazıyoruz.
 *
 * Ne yapar:
 *   1. GitHub'da dalın son commit'ini sorar; en son güncellediğimiz commit ile aynıysa çıkar.
 *   2. Depodaki izinli dosyaları (bot.js, komutlar.js, …) indirir, atomik yazar.
 *   3. Yazdığı JS dosyalarını `node --check` ile denetler; bozuksa ESKİ hâllerine döndürür.
 *   4. package-lock.json değiştiyse gömülü npm ile `npm ci --omit=dev` çalıştırır,
 *      başarısız olursa node_modules'ü eski hâline döndürür.
 *
 * Asla dokunmaz: .env, guncelle.env, veri/, node/, node_modules/, kutuphane/
 *
 * Ayarlar: guncelle.env (veya ortam değişkeni)
 *   GITHUB_JETON=github_pat_...      (özel depo için gerekli; salt-okunur yeter)
 *   GITHUB_DEPO=taekontr/WhatsApp-
 *   GITHUB_DAL=main
 */
import { readFile, writeFile, rename, mkdir, rm, chmod } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = fileURLToPath(new URL('.', import.meta.url));
const DURUM = join(KOK, '.guncelle.json');
const ENV_DOSYASI = join(KOK, 'guncelle.env');

/** Güncellenebilecek dosyalar. Bu listede olmayan hiçbir şeye dokunulmaz. */
const DOSYALAR = [
    'bot.js', 'komutlar.js', 'komut-dinleyici.js',
    'package.json', 'package-lock.json',
    'basla.sh', 'calistir.sh', 'guncelle.sh', 'guncelle.mjs', 'kutuphane-hazirla.sh',
    'test-komut.mjs', 'test-guncelle.mjs',
    'README.md', 'OKU-BENI-KURULUM.md', 'DEVIR-NOTU.md', '.env.ornek',
];
const JS_DOSYALARI = ['bot.js', 'komutlar.js', 'komut-dinleyici.js', 'guncelle.mjs'];
const CALISTIRILABILIR = ['basla.sh', 'calistir.sh', 'guncelle.sh', 'kutuphane-hazirla.sh'];

const yaz = (...a) => console.log(new Date().toISOString().replace('T', ' ').slice(0, 19), ...a);

/**
 * Gerçek Node ikilisinin yolu.
 *
 * TUZAK: Node, kendi gömülü yükleyicimizle (kutuphane/ld-linux-x86-64.so.2) başlatıldığında
 * process.execPath yükleyiciyi gösterir. Onu çalıştırmaya kalkarsak "--check" bir dosya adı
 * sanılır ve her güncelleme "bozuk" sayılıp geri alınır. Bu yüzden yolu açıkça buluyoruz.
 */
function nodeYolu() {
    if (process.env.BENGI_NODE && existsSync(process.env.BENGI_NODE)) return process.env.BENGI_NODE;
    const p = String(process.execPath || '');
    if (/ld-(linux|musl)/i.test(p)) {
        const aday = join(KOK, 'node', 'bin', 'node');
        if (existsSync(aday)) return aday;
    }
    return p;
}

function envOku(metin) {
    const d = {};
    for (const satir of metin.split('\n')) {
        const m = satir.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
        if (m) d[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
    return d;
}

async function ayarlar() {
    let dosya = {};
    if (existsSync(ENV_DOSYASI)) dosya = envOku(await readFile(ENV_DOSYASI, 'utf8'));
    const ortam = {};
    for (const k of ['GITHUB_JETON', 'GITHUB_DEPO', 'GITHUB_DAL', 'GITHUB_API', 'GITHUB_HAM', 'GITHUB_WEB']) {
        if (process.env[k]) ortam[k] = process.env[k];
    }
    const e = { ...dosya, ...ortam };
    return {
        jeton: (e.GITHUB_JETON || '').trim(),
        depo: (e.GITHUB_DEPO || 'taekontr/WhatsApp-').trim(),
        dal: (e.GITHUB_DAL || 'main').trim(),
        api: (e.GITHUB_API || 'https://api.github.com').replace(/\/+$/, ''),
        /* Dosya içerikleri API'den değil ham sunucudan: API istek sınırına (60/saat) takılmasın */
        ham: (e.GITHUB_HAM || 'https://raw.githubusercontent.com').replace(/\/+$/, ''),
        web: (e.GITHUB_WEB || 'https://github.com').replace(/\/+$/, ''),
    };
}

function basliklar(a) {
    const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'BengiBotGuncelle/1.0' };
    if (a.jeton) h.Authorization = `Bearer ${a.jeton}`;
    return h;
}

/**
 * Dalın son commit'i: önce GitHub'ın atom akışı (API sayacına SAYILMAZ),
 * olmazsa REST API. Böylece jetonsuz 60 istek/saat sınırına takılmayız.
 */
async function sonCommit(a) {
    const url = `${a.web}/${a.depo}/commits/${encodeURIComponent(a.dal)}.atom`;
    try {
        const y = await fetch(url, { headers: { 'User-Agent': 'BengiBotGuncelle/1.0' }, signal: AbortSignal.timeout(25000) });
        if (y.ok) {
            const x = await y.text();
            const sha = (x.match(/Grit::Commit\/([0-9a-f]{40})/) || [])[1];
            const baslik = (x.match(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/) || [])[1] || '';
            if (sha) {
                return {
                    sha,
                    mesaj: baslik.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim(),
                };
            }
        }
    } catch {
        /* atom alınamadı: API'yi dene */
    }
    const c = await (await istek(a, `/repos/${a.depo}/commits/${encodeURIComponent(a.dal)}`)).json();
    return { sha: String(c?.sha || ''), mesaj: String(c?.commit?.message || '') };
}

async function istek(a, yol) {
    const yanit = await fetch(`${a.api}${yol}`, { headers: basliklar(a), signal: AbortSignal.timeout(25000) });
    if (yanit.status === 404) {
        const h = new Error('404: depo ya da dosya bulunamadı' + (a.jeton ? '' : ' (özel depo için guncelle.env içine GITHUB_JETON yaz)'));
        h.kod = 404;
        throw h;
    }
    if (yanit.status === 403 || yanit.status === 429) {
        throw new Error(`${yanit.status}: GitHub istek sınırı ya da yetki sorunu (jetonun repo okuma izni var mı?)`);
    }
    if (!yanit.ok) throw new Error(`GitHub ${yanit.status} döndü`);
    return yanit;
}

/** Dosyayı atomik yaz: önce .yeni, sonra rename. */
async function dosyaYaz(yol, icerik, mod) {
    const gecici = yol + '.yeni';
    await writeFile(gecici, icerik, mod ? { mode: mod } : undefined);
    await rename(gecici, yol);
    if (mod) await chmod(yol, mod).catch(() => {});
}

/**
 * Dosyayı ESM olarak denetle.
 *
 * `node --check <dosya>` tuzağı: en yakın package.json'da "type": "module" yoksa
 * dosyayı CommonJS sayıp BASİT SÖZDİZİMİ HATALARINI GÖRMEZDEN GELEBİLİYOR. Bu yüzden
 * içeriği stdin'den `--input-type=module` ile veriyoruz.
 */
/**
 * Node'u hangi komutla çalıştıracağımızı kur.
 *
 * ASIL TUZAK: chroot'ta node/bin/node TEK BAŞINA açılmıyor
 * ("error while loading shared libraries: libdl.so.2") — kendi yükleyicisiyle
 * (kutuphane/ld-linux-x86-64.so.2) çağrılması gerekiyor; basla.sh de öyle yapıyor.
 * Bu yüzden alt süreçleri de yükleyici üzerinden başlatıyoruz.
 */
export function komutKur(node, loader, kutuphane, ekArgs = []) {
    if (loader && kutuphane && existsSync(loader) && existsSync(node)) {
        return { komut: loader, args: ['--library-path', kutuphane, node, ...ekArgs] };
    }
    return { komut: node, args: ekArgs };
}

/** Bu kurulumdaki gerçek komut. */
function nodeKomutu(ekArgs) {
    const k = join(KOK, 'kutuphane');
    return komutKur(nodeYolu(), join(k, 'ld-linux-x86-64.so.2'), k, ekArgs);
}

function jsDenetle(yol) {
    let icerik;
    try {
        icerik = readFileSync(yol);
    } catch (h) {
        return `dosya okunamadı: ${h.message}`;
    }
    const { komut, args } = nodeKomutu(['--check', '--input-type=module']);
    const r = spawnSync(komut, args, { cwd: KOK, input: icerik, encoding: 'utf8' });
    return r.status === 0 ? null : (r.stderr || r.stdout || 'sözdizimi hatası').split('\n').slice(0, 3).join(' ');
}

async function npmKur() {
    const npmCli = join(KOK, 'node', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (!existsSync(npmCli)) return 'gömülü npm yok, bağımlılıklar elle kurulmalı';

    const nm = join(KOK, 'node_modules');
    const yedek = join(KOK, 'node_modules.eski');
    if (existsSync(yedek)) await rm(yedek, { recursive: true, force: true });
    if (existsSync(nm)) await rename(nm, yedek);

    const { komut, args } = nodeKomutu([npmCli, 'ci', '--omit=dev']);
    const r = spawnSync(komut, args, {
        cwd: KOK,
        encoding: 'utf8',
        env: { ...process.env, PATH: join(KOK, 'node', 'bin') + ':' + (process.env.PATH || '') },
    });

    if (r.status === 0) {
        if (existsSync(yedek)) await rm(yedek, { recursive: true, force: true });
        return null;
    }
    // geri al
    if (existsSync(nm)) await rm(nm, { recursive: true, force: true });
    if (existsSync(yedek)) await rename(yedek, nm);
    return (r.stderr || r.stdout || 'npm ci başarısız').split('\n').slice(-3).join(' ');
}

async function main() {
    const a = await ayarlar();
    let durum = {};
    try { durum = JSON.parse(await readFile(DURUM, 'utf8')); } catch { /* ilk çalıştırma */ }

    let commit;
    try {
        commit = await sonCommit(a);
    } catch (h) {
        if (/^403/.test(String(h.message))) {
            yaz('GitHub istek sınırı (403). Sonraki turda yeniden denenecek.');
            return 0; // hata değil: sınır saatlik, kendiliğinden açılır
        }
        throw h;
    }
    const sha = String(commit?.sha || '');
    if (!sha) throw new Error('commit bilgisi okunamadı');

    if (durum.sha === sha) {
        yaz(`Güncel (${sha.slice(0, 7)}), yapılacak yok.`);
        return 0;
    }
    yaz(`Yeni sürüm: ${sha.slice(0, 7)} — ${String(commit?.mesaj || '').split('\n')[0].slice(0, 80)}`);

    /* 1) İndir (hepsi bellekte: toplam birkaç yüz KB)
          raw.githubusercontent.com API sayacına sayılmaz. */
    const yeni = {};
    const atlanan = [];
    for (const ad of DOSYALAR) {
        const url = `${a.ham}/${a.depo}/${sha}/${ad}`;
        try {
            const yanit = await fetch(url, {
                headers: a.jeton ? { Authorization: `Bearer ${a.jeton}`, 'User-Agent': 'BengiBotGuncelle/1.0' } : { 'User-Agent': 'BengiBotGuncelle/1.0' },
                signal: AbortSignal.timeout(25000),
            });
            if (yanit.status === 404) { atlanan.push(ad); continue; } // depoda yok
            if (!yanit.ok) throw new Error(`ham dosya ${yanit.status}: ${ad}`);
            yeni[ad] = Buffer.from(await yanit.arrayBuffer());
        } catch (h) {
            throw new Error(`${ad} indirilemedi: ${h.message}`);
        }
    }
    if (!yeni['bot.js']) throw new Error('bot.js indirilemedi, güncelleme yapılmadı');
    if (atlanan.length) yaz(`Depoda olmayan dosyalar atlandı: ${atlanan.join(', ')}`);

    /* 2) Eskileri sakla, yaz */
    const eski = {};
    for (const ad of Object.keys(yeni)) {
        const yol = join(KOK, ad);
        eski[ad] = existsSync(yol) ? await readFile(yol) : null;
    }

    for (const [ad, icerik] of Object.entries(yeni)) {
        const mod = CALISTIRILABILIR.includes(ad) ? 0o755 : undefined;
        await dosyaYaz(join(KOK, ad), icerik, mod);
    }

    /* 3) Sözdizimi denetimi: bozuksa geri al */
    for (const ad of JS_DOSYALARI) {
        if (!yeni[ad]) continue;
        const hata = jsDenetle(join(KOK, ad));
        if (hata) {
            for (const [geri, icerik] of Object.entries(eski)) {
                if (icerik) await dosyaYaz(join(KOK, geri), icerik, CALISTIRILABILIR.includes(geri) ? 0o755 : undefined);
            }
            yaz(`HATA: ${ad} sözdizimi bozuk, dosyalar geri alındı → ${hata}`);
            return 1;
        }
    }

    /* 4) Bağımlılıklar değişti mi
       Yalnız sürüm numarası değiştiyse npm ci çalıştırmıyoruz: gereksiz ağ + risk. */
    const imza = (buf) => {
        try {
            const d = JSON.parse(String(buf));
            const al = (x) => JSON.stringify(Object.entries(x || {}).sort());
            return al(d.dependencies) + '|' + al(d.devDependencies) + '|' + al(d.optionalDependencies);
        } catch {
            return null;
        }
    };
    const bagimlilikDegisti = Boolean(yeni['package.json']) &&
        imza(yeni['package.json']) !== (eski['package.json'] ? imza(eski['package.json']) : null);
    const modulYok = !existsSync(join(KOK, 'node_modules'));
    if (bagimlilikDegisti || modulYok) {
        yaz(modulYok ? 'node_modules yok, bağımlılıklar kuruluyor…' : 'Bağımlılıklar değişti, kuruluyor…');
        const hata = await npmKur();
        if (hata) yaz(`UYARI: npm ci başarısız (${hata}) — node_modules eski hâline döndürüldü.`);
        else yaz('Bağımlılıklar kuruldu.');
    }

    /* 5) DURUM */
    await writeFile(DURUM, JSON.stringify({ sha, zaman: new Date().toISOString(), depo: a.depo, dal: a.dal }, null, 2));

    let surum = '?';
    try { surum = JSON.parse(yeni['package.json']?.toString('utf8') || '{}').version || '?'; } catch { /* yok */ }
    yaz(`Güncellendi → v${surum} (${sha.slice(0, 7)}). Bir sonraki turda yeni kod çalışır.`);
    return 0;
}

/* Yalnız doğrudan çalıştırılınca main(); testler import edebilsin. */
const dogrudan = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudan) {
    try {
        process.exitCode = await main();
    } catch (h) {
        yaz('HATA:', h.message || h);
        process.exitCode = 1;
    }
}
