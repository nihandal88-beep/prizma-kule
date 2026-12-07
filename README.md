# Prizma Kule · WebXR (Quest 3 + masaüstü)

Prizma Kule oyununun VR'a uyarlanmış hali. Aynı link iki yerde açılır:

- **Masaüstü (Chrome/Edge):**
  - **Kule görünümü** orijinal oyunun 3D hali. Bloğa tıkladığında seçili oyuncu oraya gider.
  - Ok tuşları Oyuncu 1'i, WASD Oyuncu 2'yi yürütür. Boşluk ile zıplar.
  - İkili dans, Otur ve Şeffaflık çalışır. Her blok kendi notasını çalar.
  - **Yürü (1. şahıs)** modu: kulenin üstünde kendin dolaşırsın.
- **Meta Quest 3 (Quest Browser):** **VR'a gir** ile kuleye gerçek ölçekte girersin. Bir blok 2 m, merkez kule 8 m yüksek.

## El hareketleri

Önceki projelerdeki el takibi kuralları aynen geçerli.

| Hareket | Ne yapar |
|---|---|
| Başparmak + **işaret** pinch | Baktığın yöne yürü |
| Başparmak + **serçe** / **yüzük** | Sağa / sola dön |
| Bırak | Dur |
| **Kulenin üstündeyken** tek el başparmak + **orta parmak**, eli yukarı / aşağı götür | **Önündeki sütunun yüksekliği** (her 12 cm = 1 blok, 0–6 blok) |
| **Kulenin üstündeyken** iki el başparmak + orta parmak, ayır / yaklaştır | **Şeffaflık** |
| İşaret parmağının ucuyla bir bloğa dokun | O blok notasını çalar ve parlar |

- **Yürüme kuralları** orijinal oyunun geçiş kurallarıyla aynı:
  - Bir blok yükseğe çıkabilirsin; iki blok yükseklik duvar sayılır.
  - Aşağı inebilirsin.
  - Tünellere yalnızca kendi yönünden girersin; tünelin yan duvarlarından ve tavanından çıkamazsın.
- **Ses:**
  - Her bloğa geldiğinde o bloğun notası çalar.
  - Tünelde tek bir ses kesilmeden perde değiştirerek seninle birlikte süzülür.
- **Düzenleme:**
  - Düzenlenecek sütun altın renkli kutuyla işaretlenir.
  - Kule değişince oyuncular kendi bloklarında kalır. Silinen bir bloktaki oyuncu en yakın bloğa geçer.
- **Klavye (Yürü modu):** W/S, A/D, Shift, R. **E/Q** önündeki sütunu yükseltir / alçaltır.

## Yükleme (GitHub Pages)

1. github.com'da **+ → New repository** ile `prizma-kule` adında **Public** bir depo aç.
2. **uploading an existing file** linkine tıkla ve klasörün **içindekileri** sürükle: `index.html`, `js/`, `tests/`, `README.md`, `.nojekyll`. Sonra **Commit changes**.
3. **Settings → Pages → Deploy from a branch → main → /(root) → Save**. Birkaç dakika sonra `https://KULLANICI.github.io/prizma-kule/` açılır.
4. **Quest 3:**
   - Ayarlar → Hareket takibi → **El takibi**'ni aç.
   - Quest Browser'da linki aç ve **VR'a gir**'e bas. Kulenin önünde, alçak köşe basamaklarının karşısında başlarsın.

Bilgisayarda sunucusuz açmak için ayrıca tek dosya sürümü var: `Prizma-Kule.html`.

## Teknik

- **Kütüphane ve kurallar:** three.js r170. Blok grafiği, geçiş kuralları, rota bulma, ses motoru, figür pozları ve dans orijinalden birebir taşındı.
- **Dosyalar:**
  - `js/tower.js`: ızgara, grafik, 1. şahıs yürüme kuralları
  - `js/game.js`: oyuncular ve ses
  - `js/figures.js`: 3D figürler
  - `js/world.js`: sahne
  - `js/main.js`: modlar, eller, düzenleme
  - El takibi modülleri önceki projelerle aynı.
- **Testler:** `node tests/run-tests.mjs` (46 test). El hareketleri, orijinal grafik, tünel ve duvar kuralları ile düzenleme sonrası oyuncuların yerinde kalması test ediliyor.

**Henüz test edilmedi:** Gerçek Quest 3'te VR ve gerçek ellerle düzenleme. Bu ortamda Quest yok.
