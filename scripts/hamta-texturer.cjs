// Hämtar de fotograferade materialen och himlarna (Poly Haven, CC0) till public/texturer och public/himlar.
// De ligger inte i git (ca 170 MB). Kör: node scripts/hamta-texturer.cjs public
const fs = require('fs'), path = require('path');
const root = process.argv[2];
// Löven (LeafSet024, LeafSet019) kommer från ambientCG som zip-filer: packa upp *_Color.jpg → farg.jpg,
// *_Opacity.jpg → alfa.jpg och *_NormalGL.jpg → relief.jpg i public/texturer/<namn>/.
const tex = { '2k': 'wood_floor,oak_wood_planks,wood_planks_grey,large_grey_tiles,smooth_concrete_floor,white_planks_clean,red_brick,yellow_bricks,white_plaster_rough_01,roof_tiles,clay_roof_tiles_02', '1k': 'bark_brown_02,pine_bark,leafy_grass,gravel_floor,asphalt_02,yellow_flower_mulch,square_concrete_pavers' };
const skies = 'kloofendal_48d_partly_cloudy_puresky,qwantani_morning_puresky,belfast_sunset_puresky,kloofendal_overcast_puresky'.split(',');
const H = { headers: { 'User-Agent': 'husbyggare-dl' } };
const save = async (url, file) => {
  const r = await fetch(url, H);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
};
(async () => {
  for (const [res, ids] of Object.entries(tex))
    for (const id of ids.split(',')) {
      const f = await (await fetch('https://api.polyhaven.com/files/' + id, H)).json();
      for (const [k, name] of [['Diffuse', 'farg'], ['nor_gl', 'relief'], ['arm', 'arm']])
        await save(f[k][res].jpg.url, path.join(root, 'texturer', id, name + '.jpg'));
      console.log('ok', id);
    }
  for (const id of skies) {
    const f = await (await fetch('https://api.polyhaven.com/files/' + id, H)).json();
    await save(f.hdri['4k'].hdr.url, path.join(root, 'himlar', id + '.hdr'));
    console.log('ok', id);
  }
})().catch((e) => { console.error(e); process.exit(1); });
