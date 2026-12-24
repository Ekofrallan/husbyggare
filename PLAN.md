# Husbyggare – plan

Ett verktyg för att rita ett hus tillsammans (med "Sims-känsla" på sikt) och sedan se hur det
faktiskt skulle byggas: grund, stomme, tak, VA/avlopp, el, ventilation, materiallista och kostnad.
Resultatet lämnas till en arkitekt för granskning.

> Verktyget är till för att förstå, planera och uppskatta. Det ersätter inte konstruktör,
> behörig elinstallatör, VVS-företag eller arkitekt.

## Grundprincip

**Det man ritar är den enda sanningen.** Husmodellen (våningar, väggar, öppningar, rum, tak)
sparas. Allt annat – plattan, reglarna, rören, elen, ventilationen – räknas fram av
*regelmotorer* som läser modellen och producerar komponenter + varningar. Flyttar man en vägg
räknas allt om.

Regelvärden (c/c-avstånd, fall, luftflöden, uttag per rum …) ligger i datatabeller, inte i koden.

## Teknik

- Webbapp: TypeScript + React + Vite
- 2D-planritning: SVG
- 3D: Three.js via React Three Fiber (fas 2)
- Lagring: JSON-fil per hus (+ autospar i webbläsaren)
- Kan senare paketeras som Windows-program (Tauri/Electron) utan omskrivning

## Avgränsning för första versionen

Ett plan, platta på mark, regelstomme i trä, sadeltak. Svenska regler (BBR, EKS, Säker Vatten,
SS 436 40 00, SS 437 01 02) som utgångspunkt.

## Faser

1. **Grund & 2D-editor** – husmodell, rita väggar med snäpp och mått, dörrar/fönster,
   automatiska rum med yta, ångra/gör om, spara/öppna.
2. **3D-vy** – extruderade väggar, öppningar, tak, gå runt, lagerväxlare.
3. **Ritningsexport till arkitekten** – PDF/DXF i skala med måttsättning, fasader, enkel sektion.
4. **Material & möbler** – tapeter/golv/fasad från egna bilder, möbelbibliotek i rätt mått.
5. **Byggtekniska lager**
   - Grund: kantelement, EPS, radonskydd, armering, betongvolym, dränering, ingjutna genomföringar
   - Stomme: syll, reglar c/c 600, hammarband, avväxlingar, bärande väggar, väggens skikt
   - Tak: takstolar, råspont, papp, läkt, taktäckning, takavvattning
   - VA/avlopp: spillvatten med fall, luftning, rensning, rör-i-rör, fördelarskåp, våtrum
   - El: uttag/brytare/armaturer, central, grupper, jordfelsbrytare, tomrör
   - Ventilation: FTX/frånluft, flöden (≥ 0,35 l/s·m²), kanaldragning
   - Klimatskal/energi: U-värden, ungefärligt primärenergital, uppvärmning
6. **Resultat** – materiallista, kostnadskalkyl, byggordning/tidslinje, varningar,
   checklista för bygglov/startbesked/kontrollplan.

## Status

### Fas 1 – klart (2026-12-02)
- [x] Husmodell (väggar, dörrar, fönster, rumsetiketter) med normalisering (T-anslutningar, korsningar, sammanslagning)
- [x] 2D-editor: Rum (rektangel), Vägg (kedja, vinkellås 45°, linjering, exakt längd i meter), Dörr, Fönster
- [x] Snäpp mot hörn, väggar och rutnät
- [x] Automatiska rum med golvarea (insida vägg), namn och typ
- [x] Markera, dra hörn/väggar/öppningar, egenskapspanel, ta bort
- [x] Ångra/gör om, autospar i webbläsaren, spara/öppna fil (.hus.json)

### Kända förbättringar
- [ ] Snygga hörn vid sneda väggar (geringsfogar i stället för fyrkantiga ändar)
- [ ] Måttkedjor på ytterkant (som en arkitektritning) i stället för centrumlinjemått
- [ ] Flera våningar (modellen stöder det, UI saknas)

### Fas 2 – klart (2026-12-02)
- [x] 3D-vy (Three.js) med väggar uppdelade runt dörrar och fönster, golv i rumsfärg, sadeltak med gavlar
- [x] Lägen: 2D / 2D + 3D / 3D, "Hela väggar" / "Väggar nere", tak av/på, återställ kamera
- [x] Markera väggar, öppningar och rum genom att klicka i 3D (synkat med 2D)
- [x] Snäpp kant-i-kant mellan dörrar och fönster

### Kända förbättringar (3D)
- [ ] Taket är ett sadeltak över husets omskrivande rektangel – fungerar bäst för rektangulära hus
- [ ] Taktyp, taklutning och utsprång ska gå att ställa in
- [ ] Gå-runt-läge (förstapersonsvy)

### Fas 3 – klart (2026-12-02)
- [x] Riktiga väggkonturer med geringade hörn och T-anslutningar (används i 2D och på ritningar)
- [x] Planritning: poché-väggar, dörr-/fönstersymboler, rumsnamn + area, måttkedjor på alla fyra sidor
- [x] Fasader mot söder/öster/norr/väster med fönster, dörrar, tak och höjdmarkeringar
- [x] Ritningsblad A3/A4 med titelruta, skala (auto/1:50/1:100/1:200), skalstock, norrpil och "Skiss – ej bygghandling"
- [x] Export: PDF (vektor, två blad) och DXF (plan 1:1 i mm, lager per typ)
- [x] Förhandsvisning i appen (knappen "Ritningar…")

### Kända förbättringar (ritningar)
- [x] Sektion genom huset (se nedan)
- [ ] Invändiga mått (rumsmått)
- [ ] Välja var norr är
- [ ] Fasader för hus som inte är rektangulära (taket följer fortfarande omskrivande rektangel)

### Våningar och trappor – klart (2026-12-02)
- [x] Flera våningar: ovanvåningar och källare (nivå −1), ytterväggar kopieras från närmaste våning
- [x] Våningsväljare i 2D (PgUp/PgDn), våningen under visas som streckad stödbild
- [x] Väggar, hörn och nya väggar snäpper mot våningen under (Alt = fritt)
- [x] Vägghöjd per våning, golvnivåer räknas ut (bjälklag 300 mm)
- [x] Rak trappa: placera, flytta, vrid; antal steg, steghöjd, stegdjup och tumregeln 2h + d kontrolleras
- [x] Trapphål på våningen ovanför (2D, 3D och ritning)
- [x] 3D: våningarna staplas, våningar ovanför den aktiva döljs (som i Sims), tak på översta
- [x] Ritningar: ett planblad per våning, fasader med alla våningar (källare streckad under mark), DXF med alla våningar

### Kända förbättringar (våningar)
- [x] Källarens byggteknik (betongväggar, fuktskydd, dränering, schakt) – se "Källaren i detalj" nedan
- [x] L- och U-trappor: vilplan eller svängda steg (3 per kvartsvarv), sväng åt höger/vänster, välj antal steg före och efter svängen, stegdjup (2D, 3D, ritning och trapphål)
- [ ] Spiraltrappor
- [x] Kopiera och klistra in dörrar och fönster (Ctrl+C / Ctrl+V eller "Kopiera och placera"): kopian får samma mått och modell och sätts ut genom att klicka på väggar, även på andra våningar
- [x] Server: Docker-container (port 3002, nås över Tailscale) som sparar husen centralt – Spara/Öppna mot husarkivet, versionshistorik, papperskorg, varning om huset sparats från en annan dator, nyare version hämtas automatiskt. Uppdateras med "Uppdatera servern.cmd"
- [x] Väggtypen Räcke (1,1 m, stolpar + handledare + glas i 3D, tunn linje i plan) och rumstypen Luftrum (inget golv, öppet ner till våningen under): bjälklaget får hål med kantbalk (även trapphål), luftrum räknas inte i area/Atemp och får ingen el, värme eller ventilation, uttag hamnar inte på räcken
- [x] Grund-verktyget (G): lägg själv ut grund som rektangel på nedersta våningen – isolerad platta, oisolerad betongplatta eller plintar – med 3D, ritning, mängder och råd. Väggtyperna Oisolerad yttervägg och Öppen sida (stolpar + bärlina) samt rumstypen Carport/garage (ouppvärmd, utanför boyta/Atemp och husets isolerade platta, varning om den saknar grund). Taket klarar skarvar mellan tjocka och tunna ytterväggar
- [x] Nockriktning per flygel (vänster–höger / upp–ner / auto) under Tak. Takstolstyperna Limträbalk och Stålbalk: bärande nockbalk på pelare (mittpelare vid långa spann), takbjälkar c/c 600, helt öppet till nock, egna mängder, arbetsordning och vinklar
- [x] En innervägg som fortsätter rakt ut från ett ytterväggshörn förskjuts automatiskt så att insidorna går i liv (inget hack) – i 2D, ritning, rum/areor, 3D och stomme
- [x] Dörrtyperna Garageport (takskjutport) och Öppning (hål utan dörr). Öppen sida har stolpar bara i hörnen upp till 6 m
- [x] Tak: "Ett långt tak" – övervåningens tak fortsätter över lägre delar: i nockens förlängning (samma tak) eller på takfallets sida (släptak) när höjden räcker. Väggarna under byggs upp till taket, släpsparrar i mängderna
- [ ] Rumsetiketten kan hamna ovanpå trappan
- [ ] Vind/ovanvåning under snedtak (knävägg, takkupor)

### Fas 4 – klart (2026-12-02)
- [x] Materialbibliotek (37 st) som ritas fram i webbläsaren: golv, väggfärger/kakel/tapet, fasadpanel/tegel/puts, takpannor/plåt
- [x] Golv- och väggmaterial per rum, fasad och tak för hela huset
- [x] Golvets läggriktning per rum (↔, ↕, 45°, längs längsta väggen eller valfri vinkel)
- [x] Egna material från bild: beskärs till kvadrat, kan göras sömlösa, storlek i cm, sparas i husfilen
- [x] Texturer i rätt skala i 3D (och golvmönster i 2D)
- [x] Möbelkatalog med 32 möbler (vardagsrum, kök, sovrum, bad/tvätt, kontor, övrigt), byggda av enkla former
- [x] Placera, fäst mot vägg, flytta, vrid (Q/E), ändra mått och färg, kopiera
- [x] Möbler i 3D och som tunna konturer på planritningen (kan stängas av)
- [x] Vrida möbler fritt: blått vridhandtag i ritningen (15°-steg, Shift = fritt), vinkelfält i panelen, Q/E = 90°, Shift+Q/E = 15°

### Kända förbättringar (fas 4)
- [ ] Måla en enskild vägg (i dag gäller väggmaterialet hela rummet)
- [ ] Riktiga 3D-möbelmodeller (t.ex. glTF) som alternativ till de enkla formerna
- [ ] Egna material sparas i webbläsarens lagring – många stora bilder kan fylla den; spara fil regelbundet
- [ ] Hörnskåp och sammanhängande köksbänkar

### Fas 5a – konstruktion klar (2026-12-02)
- [x] Ramverk för bygglager (src/construction): byggdelar, mängder, råd och arbetsordning per lager
- [x] Grund: platta på mark (makadam, EPS 300, kantelement, kantbalk, förstärkning under bärande väggar, dränering) och källargrund
- [x] Stomme: syll, hammarband, reglar c/c 600, avväxlingar, kortlingar, bröstningsregel; väggskikt som mängder
- [x] Bjälklag: följer våningens verkliga form (även L/U), kantbalk runt om, spännvidd kontrolleras mot bärande väggar, varning vid utkragning
- [x] Takstolar (fackverk c/c 1200), råspont, papp, läkt, pannor/plåt, takavvattning, vindsisolering
- [x] 3D-läge "Byggdelar" med lager av/på, byggpanel med arbetsordning och materiallista (CSV för Excel)

### Kända förbättringar (5a)
- [ ] Bjälkar åt olika håll i olika delar av ett L-format hus

### Tak för alla husformer – klart (2026-12-02)
- [x] Husets form delas i överlappande flyglar (L = 2, U = 3, O = 4); flyglar som möter en tvärgående flygel kortas vid dess nock → kilrännor
- [x] Taktyper: sadeltak, valmat tak, pulpettak, platt tak – lutning och takfotsutsprång valbara
- [x] Takstolstyper: fackverk (kall vind), saxtakstol (lutande innertak), inredningsbar vind (knäväggar, hanbjälke, yta ≥ 1,9 m)
- [x] Rumstypen "Innergård / ute" ger hål i tak, grund och bjälklag och räknas inte som golvyta
- [x] Tak i 3D, på fasadritningar och i byggdelsläget (takstolar, valmsparrar, mängder, råd om lutning/material)
- [x] Tak på varje våning som inte har någon våning ovanför (t.ex. 1,5-planshus, garage i vinkel)
- [x] Lägre del mot en fasad på våningen ovanför får pulpettak som lutar bort från fasaden (lutning sänks så högsidan hamnar under fönstren); ände mot fasad utan utsprång
- [x] Tolerans för nästan raka väggar (± 40 mm), takkontroll i panelen och knappen "Räta upp väggarna" (≤ 3° snett)
- [x] Bryta väggar: dubbelklick (eller knapp) ger en brytpunkt – dra punkten för ett hörn, dra en del för en utbyggnad med nya väggar
- [x] Filterlista i 3D: välj fritt vilka delar som syns (ytterväggar, innerväggar – av = även ytterväggens insida bort så stommen syns inifrån, fönster/dörrar, golv, trappor, möbler, yttertak, grund, regelverk, bjälklag, takstolar) + snabbval Färdigt hus/Stomme/Allt. Plats för VA, El och Ventilation (5b–5d) som egna element
- [x] Vinklar mellan flyglar: kall vind får pålagda takstolar (ränndalssats); saxtakstol/inredningsbar vind avväxlas med bärande dubbla takstolar, avkortade takstolar, ränndalssparrar, nockbalk och kortsparrar
- [x] Valbart hur vinklar byggs: genomgående takstolar + pålagda (standard för fackverk) eller öppen vinkel (standard för sax: klippta takstolar längs ränndalen; vind: avväxling)
- [x] Hus med väggar som är sneda med flit får ett tak som följer väggarna (2026-12-12)

### Kvar i fas 5
- [x] 5b VA och avlopp: tappställen ur porslinet (WC, handfat, dusch, badkar, tvätt-/diskmaskin, diskbänk), golvbrunnar i badrum/tvätt, spillvatten med fall 1:100 under plattan och i bjälklaget, stam + luftning, rensbrunn, rör-i-rör KV/VV från fördelarskåp med VVB (placeras på ledig vägg, helst teknikrum), servisledning, stuprör + dagvattenledning runt huset, tätskikt, materiallista och varningar. Eget element i filterlistan
- [x] Val: vattenrör på bottenvåningen i plattan (standard för platta på mark) eller i taket (standard för källare) – i taket går de i bjälklaget under ovanvåningen, annars i installationsskiktet
- [x] 5c El: elcentral på ledig vägg (hall/teknik), mätarskåp + serviskabel, takuttag per rum, strömbrytare vid dörrens handtagssida, vägguttag efter tumregel (≈1 per 4 m²) förbi dörrar och höga möbler, uttag för kök/bad/tvätt/spis (3-fas), brandvarnare per våning, utebelysning + utomhusuttag vid ytterdörrar, kablar i VP-rör i bjälklag/installationsskikt, gruppuppskattning, materiallista. Eget element i filterlistan
- [x] El-verktyget (L) i ritningen: flytta, ta bort och lägg till uttag, strömbrytare och taklampor (även automatiska); dubbeldörrar räknas som en öppning; Återställ per våning. VA-råd om skyddsrör och håltagning
- [x] Tak: smala remsor (väggtjocklek) får inget eget tak; pulpettak mot fasad vrids mot den sida som ligger an längst; varning när pulpetlutningen blir för flack för pannor
- [x] Stomme: öppningar dikt an varandra (kopplade fönster) får gemensam avväxling utan regel emellan
- [x] Skjutdörrar (Dörr-verktyget → Skjutdörr) med modellerna glasparti, vägghängd och pocket – i 2D, 3D, fasad och plan; fler modeller kan läggas till i SLIDE_MODELS
- [x] 5d Ventilation och energi: flöden enligt BBR (≥0,35 l/s·m², frånluft kök/bad/wc/tvätt + kök i öppen planlösning, tilluft torra rum), FTX eller F, aggregat på ledig vägg (teknik/tvätt), kanaler i sänkt tak/på vind (färgkodade), don, uteluft/avluft, köksfläkt, värmepump (luft/vatten, berg, FVP, fjärrvärme, el) och golvvärmemängder, energiberäkning (U-värden, Um, uppvärmning, köpt energi, primärenergital mot BBR) per klimatort. Eget element i filterlistan
- [x] Värme per våning: golvvärme (slingor i plattan/spårskivor) eller element under fönstren – påverkar mängder och värmepumpens verkningsgrad
- [x] Golvvärme: fördelare per våning (bottenvåningen med shunt intill värmekällan, helst teknikrum); rum delas i rektangulära zoner ≤ 20 m² med snäckslinga (motflöde, fram och retur vid samma kant); fram-/returledningar i ordnade spår från fördelaren, dragningen väljs så att ledningarna inte korsar varandra; slingorna visas bara för vald våning
- [x] Rumstypen Uterum (ouppvärmt): ingen värme/ventilation, utanför Atemp och klimatskal
- [x] Genom taket: avluft, köksfläkt och VA-luftning slutar vid första takytan ovanför (takhuv). Ledningar till övre våningar går via schakt under våningen och håller sig inom våningens yta – aldrig utanför huset

### Gå-läge och trapphål – klart (2026-12-02)
- [x] Gå omkring i huset som en person (3D → "Gå runt"): ögonhöjd 1,6 m, W/A/S/D eller pilarna, dra i bilden för att titta, Shift för att springa, Esc för att sluta. Man går inte genom väggar (men genom dörrar och öppningar), går upp och ner i trapporna och ser hela huset med tak. Joystick på pekskärm
- [x] Trapphål i golvet ovanför även för L- och U-trappor som bara delvis ligger under ett rum, och i rum av alla former (golvet delas i bitar runt trappan). Bjälklagets kantbalkar läggs bara där det finns bjälklag
- [x] Startpunkt för gå-läget: markera en dörr → "Gör till entré" (man börjar utanför den, vänd mot den; följer med om dörren flyttas), eller "Börja här nästa gång" i gå-läget. Visas som ett grönt S i ritningen. Utan vald punkt börjar man utanför den bredaste ytterdörren. Hamnar startpunkten i en trappa eller vägg flyttas man till närmaste lediga plats

### Snyggare 3D – första lyftet (2026-12-03)
- [x] Val i 3D-vyn: ✨ Snygg eller ⚡ Snabb bild (sparas i webbläsaren; telefoner börjar med snabb). Snygg: himmelsljus med reflexer (räknas fram i webbläsaren), himmel, mjukare och skarpare solskuggor, mjuka skuggor i hörn och under trappor/möbler (N8AO), färgkurva som behåller färgerna och kantutjämning. Kvar till senare: bättre material, riktiga 3D-möbler, fotorealistisk bild

### Innertak och väggar upp till taket (2026-12-03)
- [x] Vitt innertak i 3D: platt i väggarnas överkant (fackverk, inredningsbar vind, pulpet, platt tak), lutande med halva taklutningen (saxtakstol) eller längs taket upp till nocken (limträ-/stålbalk). Under en våning ovanför: vitt tak under bjälklaget. Innertaket syns bara underifrån, så man ser fortfarande in uppifrån
- [x] Limträ-/stålbalk: välj synliga takbjälkar och nockbalk eller slätt innertak (bara nockbalken syns)
- [x] Gavlar och innerväggar byggs upp till innertaket (med rummets väggfärg), även under ett förlängt tak. Stommen får gavelreglar/reglar c/c 600 och sned syll, med mängder under "Väggar upp till taket"

### Trappor, räcken och rum (2026-12-03)
- [x] Trappa som kommer upp genom en vägg eller ett räcke på våningen ovanför: väggen får automatiskt en öppning där trappans hål korsar den (vanlig vägg: öppning med överstycke, räcke och öppen sida: tas bort där trappan passerar, med stolpar på var sida). Syns i 3D, 2D, ritningsexporten och stommen, och gå-läget släpper igenom. Räknas fram ur trappan – inget sparas i husfilen (src/model/stairpass.ts)
- [x] Räcken räknas aldrig som väggar under taket: de byggs inte upp till innertaket, kan inte markeras som bärande och räknas inte som stöd för en bärande vägg ovanför. En lägre del som övervåningen bara avgränsas från med ett räcke (läktare mot ett rum i dubbel höjd) får alltid övervåningens tak, även utan "Ett långt tak", så att taket aldrig vilar på räcket
- [x] Rumstexten följer med när väggar dras: etiketten behåller sitt läge i förhållande till rummet (rummet känns igen på sina väggar), och hamnar den utanför läggs den i rummets mitt – rummet tappar aldrig namn eller typ. Ritar man en ny vägg som delar rummet ligger texten kvar (src/model/tagfollow.ts)

### Fas 6 – Resultat (2026-12-03)
- [x] Knappen "Resultat…" i verktygsraden öppnar en sammanställning för hela huset med flikarna Kostnad, Materiallista, Byggordning och tid, Att kontrollera och Checklista (src/result/, src/ui/ResultDialog.tsx)
- [x] Samlad materiallista: alla bygglagrens mängder plus fönster, dörrar, golv, kakel/klinker, målning, kök, badrumsinredning, trappa, garderober och projekt-/anslutningskostnader. Export som CSV (Excel) och utskrift/PDF av hela resultatet
- [x] Kostnadskalkyl: à-pris för material och arbete per rad (ungefärliga priser 2026 inkl. moms, tydligt märkta som uppskattning), egna priser sparas i husfilen (house.cost) och följer med när mängderna ändras, osäkerhetsmarginal (standard ± 15 %), "Vi bygger själva" (bara material), totalsumma, spann och kostnad per m² boyta
- [x] Byggordning och tidslinje: projektering, bygglov/startbesked och tio byggskeden med tider räknade ur husets storlek, som tidsdiagram; varje skede visar lagrens arbetsordning
- [x] Alla varningar och råd från lagren på ett ställe (plus rum utan typ, nästan raka väggar och förenklat tak)
- [x] Checklista för bygglov, tekniskt samråd/startbesked, kontrollplan och slutbesked, anpassad efter huset (källare, trappa, räcken, FTX), bockarna sparas i husfilen (house.checklist)

### Betongväggar, källartrappa och möbler (2026-12-04)
- [x] Betonginnerväggar i källaren: knappen "Betongvägg" i vägg-verktyget (bara i källaren) eller Stomme → Betongvägg på en innervägg. 200 mm, bärande från början, randig grå på ritningen, betong i 3D (om rummet inte har en egen väggfärg). Stommen ritar ett betongblock med hål för dörrar och fönster och räknar betong, armering, formsättning och förstärkt platta i stället för reglar, gips och isolering. El får en notis om ingjutna dosor och rör
- [x] Marken (gräset) har hål över källaren och där en källartrappa går ner utanför huset. En utvändig nedgång får låga stödmurar i betong längs sidorna (inte i den övre änden eller mot källarväggen), och gå-läget går ner i trappan (src/model/ground.ts)
- [x] Möbelverktyget ligger kvar efter att en möbel ställts ut, så att man kan ställa ut flera i rad. Esc släpper möbeln, Esc igen eller V avslutar
- [x] Takbjälkar (limträ/stål) vid släptak går i ett stycke från nocken ner till den lägre delens yttervägg, med varning om mellanbalk när spannet blir över 7 m

### Kallväggar, infälld skjutdörr och rumsetiketter (2026-12-05)
- [x] Oisolerade ytterväggar längs husets ytterkontur ligger med utsidan i liv med ytterväggarnas utsida (sidoförskjutning i `wallshift.ts`), så fasaden inte får ett hack där de möts. Gäller 2D, 3D, stomme och grundens kontur
- [x] Infälld skjutdörr (pocket): stommen får en skjutdörrskassett bredvid öppningen och avväxlingen går över både öppning och kassett. Streckad linje i 2D visar var dörrbladet går in. Varningar när väggen är för tunn, för kort, av betong, eller när en vägg, dörr eller ett fönster ligger i vägen. Automatiska eluttag och brytare hamnar inte där
- [x] Rumsetiketten hamnar inte ovanpå en trappa: den flyttas till den fria del av rummet som ligger längst från väggar och trappor

### Uppvärmt garage, norr och egna kalkylrader (2026-12-05)
- [x] Rumstypen Garage (uppvärmt): ligger på husets isolerade platta, räknas i Atemp och energiberäkningen men inte i boytan, får värme, frånluft (10 l/s) och fler eluttag. Garagegolv (målad betong) i materiallistan. Varning om garaget har oisolerade väggar eller öppna sidor
- [x] Välja var norr är (`house.north`, `src/model/north.ts`): reglage i husets panel, kompassnål i ritytans hörn, solen i 3D vrids med, norrpilen på planritningarna vrids (utan "antaget") och fasadritningarna får rätt väderstreck i namnet (även nordost, sydväst osv.)
- [x] Egna rader i kostnadskalkylen (`house.cost.extra`): namn och fast belopp, t.ex. tomt eller offerter. Räknas in i totalen men inte i osäkerhetsmarginalen eller priset per m² boyta, och följer med i Excel-exporten

### Sex snabba förbättringar (2026-12-05)
- [x] Måla en enskild vägg (`wall.paint`): markera väggen och välj färg för varje sida som vetter mot ett rum. ∅ = rummets väggfärg
- [x] Invändiga rumsmått på de utskrivna planritningarna: varje väggs längd inne i rummet (mellan färdiga väggytor, mm), skriven längs väggen
- [x] Måttkedjor utanför huset även i ritytan (hörn, öppningar och totalmått, samma beräkning som på ritningarna). Knappen "Måttkedjor" slår av och på
- [x] Varning i verktygsraden när samma hus är öppet på en annan dator eller flik (servern håller reda på vilka som har huset öppet, `/api/presence`), och om de har osparade ändringar
- [x] Bilder till egna material sparas som filer på servern (`data/bilder/`, `/api/images`) i stället för inuti huset – huset och webbläsarens utrymme blir mycket mindre. Gamla inbakade bilder flyttas vid nästa sparning. "Spara fil" bakar in bilderna igen så att filen fungerar utan servern
- [x] Snygga hörn vid sneda väggar i 3D: där två väggar möts i en vinkel som inte är rät slutar väggarna i hörnet och en gerad hörnbit fyller ut (med rätt färg på varje sida)

### Tidslinjen (2026-12-05)
- [x] Startdatum för projektet (`house.schedule.start`): tidslinjen visar månader, varje fas får datum och sammanfattningen visar ungefärlig byggstart och inflyttning
- [x] Ändra en fas (`house.schedule.phases`): egen längd och väntetid före (semester, leveranstid) – faserna efter flyttas med. Återställ per fas eller alla
- [x] Egen insats per fas: "Vi gör det själva" räknar fasen som 2,5 gånger så lång, visas orange och summeras separat. Datum och egen insats följer med i utskriften

### Flyttad nock (2026-12-05)
- [x] Osymmetriskt sadeltak (`house.roof.ridgeShift`): ett reglage per flygel under "Nockens riktning" flyttar nocken i sidled. Den längre sidan behåller den valda lutningen, den kortare blir brantare och nocken högre. Takytor, gavlar, fackverkstakstolar, nockbalk med pelare och takbjälkar följer med. Varning över 50°. Går inte med sax-/vindstakstolar, vid kilrännor eller släptak (appen säger varför)

### Sektioner på ritningarna (2026-12-05)
- [x] Nytt ritningsblad "Sektioner" (`src/drawing/section.ts`) med sektion A–A och B–B nära husets mitt, en i varje riktning. Snittet flyttas automatiskt om det skulle gå längs en nock eller en vägg
- [x] Sektionen visar snittade väggar (med dörr- och fönsteröppningar), grundplatta och bjälklag, takfall med takpaket, gavlar, lutande innertak, rumsnamn med rumshöjd (RH) och höjdmarkeringar (golv, takfot, nock)
- [x] Snittlinjerna med bokstav och pil ritas på planritningarna
- [x] Eget läge för sektionerna (`house.sections`): reglage i "Ritningar…" för A–A och B–B, knappen Auto går tillbaka till automatiskt (2026-12-06)
- [x] Trappor i sektionen: steg som snittet går igenom ritas fyllda med steghöjderna, steg bakom snittet som tunna konturer. Rumsnamnet flyttas bort från trappan
- [x] Delar av en våning som inte har någon våning ovanför får innertak och rumshöjd efter taket (t.ex. rum i dubbel höjd)

### Zoner och städat gränssnitt (2026-12-06)
- [x] Zongränser (`floor.zones`, verktyget Zon, tangent Z): en osynlig streckad linje från vägg till vägg delar ett stort rum i zoner. Varje zon blir ett eget rum med typ, area och golv och får egna regler för el, VA och ventilation (t.ex. frånluft i köksdelen). Ingen vägg byggs, och inga uttag eller don hamnar längs gränsen. Omkretsen räknas bara längs riktiga väggar
- [x] Zongränsen följer med när väggarna flyttas, ändarna kan dras när gränsen är markerad, och den syns streckad på planritningen
- [x] Verktygen grupperade (Rita · Öppningar · Inredning) med egna ikoner, och ångra, gör om och visa allt som små ikonknappar
- [x] Verktygets underval (väggtyp, dörrtyp, grundtyp) i en egen list i stället för i verktygsraden – sedan 2026-12-13 direkt under verktygsraden (se nedan)
- [x] Högerpanelen i flikar: Hus, Våning, Tak och Bygg. Markerade saker visas med en knapp tillbaka till fliken. Bygg öppnas av sig själv när stommen slås på i 3D. Kortkommandona ligger hopfällda under Hus

### Öppen trappa med vangstycken (2026-12-08)
- [x] Trappan kan bäras av vangstycken på var sida eller (rak trappa) en mittbalk i stället för att vara massiv (`stair.build`). Då blir det öppet under trappan
- [x] Vangstycken eller mittbalk av limträ eller stål (`stair.beamMat`), sättsteg av/på (`stair.risers`), stolpe under vilplan eller svängda steg
- [x] I 3D: tunna plansteg, sättsteg och uppsågade vangstycken eller mittbalk. Sektionen visar bara de snittade planstegen
- [x] Fri höjd under trappan: panelen visar höjden under översta steget och från vilket steg man kan stå upprätt (2,0 m). En grön streckad linje i planen visar var
- [x] Materiallistan och kalkylen tar med vangstycken eller mittbalk (m), plansteg, sättsteg, stolpar och infästning i golv och bjälklag

### Svävande trappa (2026-12-08)
- [x] Nytt val under "Bärs av": svävande – varje plansteg (70 mm) sitter bara i väggen bredvid (`stair.build = 'svavande'`, `src/model/floatstair.ts`)
- [x] Appen känner av vilka steg som står mot en vägg och varnar för steg som inte når en vägg, väggar som inte är bärande och för tunna regelväggar. Påminner om räcke på fria sidan (BBR)
- [x] Förstärkning av väggen (`stair.wallFix`): förstärkt regelvägg (extra regel vid varje stegkant, kortling under steget, plywood), stålprofil UPE 160 med konsoler, eller massiv vägg (KL-trä/betong). Betongväggar bär stegen direkt
- [x] Förstärkningen syns i stommen i 3D och hamnar i stommens materiallista med priser; varningarna i stommens notiser. 3D visar fristående plansteg utan sättsteg

### Spiraltrappa (2026-12-08)
- [x] Ny form "Spiraltrappa" (`stair.shape = 'spiral'`): kilformade plansteg runt en mittstolpe av stål. Bredden är diametern (minst 1,2 m, förval 1,6 m)
- [x] Svänger åt höger eller vänster och vrider sig 270–540° (`stair.sweep`, förval ca 13 steg per varv). Stegdjupet mäts i gånglinjen
- [x] Panelen visar fri bredd på stegen och fri höjd under varvet ovanför (varnar under 2,0 m)
- [x] Runt hål i bjälklaget med kantbalk, i 3D syns stolpe, plansteg och räckesspjälor. Plan, sektion och gå runt fungerar som för andra trappor
- [x] Materiallistan och kalkylen: spiraltrappa komplett och infästning av mittstolpen

### Bjälkar åt olika håll i L-, T- och U-hus (2026-12-08)
- [x] Bjälklaget delas i flyglar (samma uppdelning som taket) där varje flygel spänner över sin korta sida – men bara när det ger minst 0,5 m kortare bjälkar än en riktning i hela huset. Rektangulära hus är oförändrade
- [x] Där flyglarna överlappar provas varje fördelning; den med minst skarv utan bärande vägg under (och kortast spännvidd) väljs
- [x] Skarven där bjälkarna byter riktning: vilar de på en bärande innervägg blir det en anteckning om att väggen ska stå kvar, annars en limträbalk i bjälklaget med balkskor (3D, materiallista och varning om stöd i ändarna)

### Källaren i detalj (2026-12-08)
- [x] Val i Bygg → Grund (`house.basement`): källarväggar platsgjuten betong, betongelement eller lättklinkerblock; utvändig isolering 100/150/200 mm XPS; grundvatten lågt eller högt; schakt med slänter eller spont
- [x] 3D: grundsula, källarvägg, fuktskydd (bitumenmembran), utvändig isolering, dränerande skiva, dränrör i makadam vid grundsulan, spolbrunn i varje hörn, spont och pumpbrunn (högt grundvatten), källargolv med kapillärbrytande makadam och cellplast
- [x] Mängder: schakt (slänt 1:1 eller inom spont, med arbetsutrymme), bortforsling, återfyllning, markduk, spont, väggar efter typ (betong/formsättning/armering, element/kran/fogband, block/murbruk/murfor/grundputs), fuktskydd, isolering, gropmatta, fogband vid högt grundvatten, källargolv och radonduk – alla med pris
- [x] Arbetsordning och råd efter valen, notis om slänternas utbredning och om ritad väggtjocklek inte stämmer med betong + isolering
- [x] Rättat: källarens ytterväggar räknades också som regelväggar med ytterpanel i stommen. Limträbalk och balkskor i bjälklaget har nu pris

### Bättre material i 3D (2026-12-08)
- [x] Varje material har en yta (`materialSurface` i src/model/materials.ts): fogar/skarvar, ojämn eller slät, med relief, grovhet (glans), grovhet i fogarna och ev. metall
- [x] Relief- och glansbild räknas fram ur färgbilden en gång per material (`surfaceMaps` i src/view3d/materials3d.ts): fogar i kakel, klinker och tegel ligger lägre, brädor och panel får skuggade skarvar, puts och betong blir ojämna, kakel är blankt medan fogarna är matta
- [x] Gäller även egna material från bilder
- [x] Rättat: synliga takbjälkar (tak med nockbalk) låg med mittlinjen i takets plan och stack upp ca 18 cm genom taket – syntes som läkt ovanpå pannorna. Nu ligger bjälkens överkant i takets plan, och limträbjälkarna ritas 66 mm breda

### Möbler som fäster mot varandra (2026-12-09)
- [x] När en möbel ställs ut eller dras fäster den mot en möbel den brukar stå ihop med (`snapToFurniture` i src/model/furniture.ts), efter att den fäst mot väggen. En blå etikett visar vad den fäste mot. Håll Alt för att ställa fritt
- [x] Sida vid sida med ryggarna i linje: köksbänkar (bänkskåp, diskbänk, spis, diskmaskin, kyl/frys i änden), garderober, bokhyllor, tvättmaskin och torktumlare, byråer, nattduksbord intill sängen
- [x] Köksrad runt ett hörn: skåpet ställs med kortsidan mot framkanten på raden som går vinkelrätt
- [x] Överskåp rakt ovanför bänkskåpen – mitt för eller kant i kant
- [x] Stolar jämnt fördelade runt matbordet (långsidor, kortsidor och runt bord), en stol per plats; kontorsstol vid skrivbordet; soffbord framför soffan; matta under soffbordet eller matbordet
- [x] WC: när den markeras eller ställs ut visas vändytan för rullstol (Ø 1,3 m) framför den, röd om väggar eller möbler är i vägen
- [x] Klick på överlappande möbler markerar den som sitter högst (överskåpet framför bänkskåpet, inte mattan under soffan)
- [x] Ny möbel: tvättmaskin och torktumlare staplade (tvättpelare). Den får vatten och avlopp som en tvättmaskin och två uttag bredvid sig, ett lågt för tvättmaskinen och ett högt för torktumlaren
- [x] Nya möbler: L-format hörnskåp 90 × 90 cm för köksraden, för vänster och för höger hörn. Det fäster in i rummets hörn, bänkskåpen på vinkelväggen ställer sig framför armen och raden fortsätter på den andra sidan. Ett uttag över bänken

### Fönster över flera våningar (2026-12-09)
- [x] Ett fönster som görs högre än väggen (bröstning + höjd över vägghöjden) går upp genom bjälklaget och fortsätter i väggen rakt ovanför på våningen över (`src/model/tallwindow.ts`). Fortsättningen räknas fram automatiskt och sparas inte; fönstret ändras på våningen där det börjar
- [x] Bjälklaget vid fönstret, valbart i fönstrets panel: växel (golvet går fram till fönstret, kantbalken bryts och bjälkarna hängs i en växel på dubbla bjälkar) eller öppet schakt med valbart djup (golvet hålls borta, räcke runt schaktet). Vid ett luftrum ovanför behövs inget val
- [x] 3D: ett genomgående, odelat glasparti (ingen tvärpost vid bjälklaget – ändrat efter önskemål samma dag; även fasad och sektion ritar det som ett fönster), hål i golvet och räcke runt schaktet. Gå-läget stoppas av räcket
- [x] Stomme: ingen avväxling över fönstret, hammarbandet bryts och reglarna på var sida förstärks i hela höjden. Bjälklag: växel, dubbla bjälkar, balkskor och räcke i materiallistan med pris
- [x] Planritningen på våningen ovanför visar fönstret i väggen och schaktet streckat med kryss. Sektionen och fasaderna visar fönstret i hela höjden och bjälklaget avbrutet
- [x] Varningar: ingen våning eller vägg ovanför, fönstret slutar inne i bjälklaget, krock med en öppning i väggen ovanför, för smal vägg bredvid fönstret (under 40 cm) och fönster som går upp i taket

### Fönster: hela, delade och spröjs (2026-12-09)
- [x] Varje fönster har två nya val i panelen: **Bågar** (hel ruta utan mittpost, delad i två bågar eller tre bågar) och **Spröjs** (inga, en eller två tvärspröjs, korsspröjs med 4 rutor, 6 eller 9 rutor per båge). Fönster utan eget val ser ut som förut: hela under 80 cm bredd, annars delade (`src/model/windowstyle.ts`)
- [x] Syns i 3D (mittposter och smala spröjsribbor på glaset) och i fasadritningarna. Fönster som går över två våningar delas i rutor över hela höjden
- [x] Materiallistan: "Spröjs (tillägg per fönsterbåge)" med pris

### Fönster i olika former (2026-12-09)
- [x] Fönstrets panel har valet **Form**: rektangulärt, runt (eller ovalt), halvcirkel (t.ex. ovanför en dörr) eller trekantigt (t.ex. uppe i en gavel). Formen ryms inom bredd × höjd; runt sätter höjden lika med bredden och halvcirkel halva bredden, sedan kan måtten ändras fritt (`src/model/windowstyle.ts`)
- [x] 3D: karm längs konturen och glas innanför, och väggen fylls ut runt formen med rätt fasad- och väggmaterial (ny väggdel i väggens plan, `face` i `src/view3d/build.ts`)
- [x] Fasadritningarna ritar formen, sektionen visar hur högt formen når just där snittet går
- [x] Stommen: ett vanligt rektangulärt hål med överstycke som fönstret monteras i. Materiallistan räknar formens glasyta och ett tillägg per formfönster med pris
- [x] Formfönster kan inte gå över två våningar och har inga bågar eller spröjs

### Kamin, eldstad och skorsten (2026-12-09)
- [x] Ny möbelgrupp **Kamin och eldstad**: braskamin, kakelugn och öppen spis (murad). Varje eldstad har obrännbart väggskydd bakom och golvskydd framför, och fäster mot väggen
- [x] Varje eldstad får automatiskt en **skorsten** (räknas fram, sparas inte – `src/model/chimney.ts`): isolerad stålskorsten Ø 25 cm för braskamin och kakelugn, murad 60 × 60 cm för öppen spis. Den går rakt upp genom våningarna ovanför och ut genom taket, med mynningen 1 m över taket där den går ut (förenklad regel). Flyttas med eldstaden
- [x] 3D: skorstenen inne i rummen, hål i golven ovanför och delen ovanför taket med huv/plåtavtäckning. Klick på skorstenen markerar eldstaden
- [x] Plan (editor och ritning) visar skorstenen på våningarna ovanför, fasaderna visar den ovanför taket
- [x] Bjälklaget växlas runt skorstenen med 10 cm brandavstånd. Varningar och råd: skorsten genom en vägg, inget tak ovanför, anmälan till kommunen, besiktning av skorstensfejaren, taksäkerhet för sotaren, tilluft i täta hus, takstolarnas placering och mynningens höjd
- [x] Materiallistan: eldstaden, skorsten per meter (stål eller murad), takgenomföring, taksäkerhet, växling i bjälklaget och bygganmälan/besiktning – med priser

### Uppfart (2026-12-09)
- Nytt verktyg **Uppfart** (U) med tre sorter: **svängd infart** (klicka punkter, blir en mjuk kurva, dubbelklick/Enter avslutar), **rondell** (mitten + ytterkant, med planterad ö) och **parkering/vändplan** (rektangel med rundade hörn). Material **grus eller asfalt**.
- Ritas på våningen i marknivå, syns i planen, i planritningen och i 3D med kantsten och grön ö. Markera för att flytta, dra i handtagen för att forma om; panelen ändrar material, bredd, radier och kantsten.
- Materiallistan: grus- resp. asfaltsyta (m², med schakt, geotextil och bärlager), kantsten (m) och plantering i ön (m²), med à-priser.

### Enkel trädgård (2026-12-09)
- Verktyget Uppfart heter nu **Tomt** (U) och har även materialen **gräsmatta** och **rabatt** – samma mjuka former (svängd gång, rund, yta med rundade hörn). Rabatter får kantsten, gräsmattan inte (går att slå på). Gräset ritas underst och rabatterna överst.
- Ny möbelgrupp **Trädgård**: lövträd, fruktträd, gran/barrträd, buske, liten buske, häck och blommor/perenner. Klot- och konformer i 3D, runda symboler utan ram i planen. Växterna syns i 3D även när möblerna är dolda och kommer alltid med på planritningen.
- Materiallistan: gruppen **Tomt: uppfart och trädgård** med gräsmatta och rabatt (m²), kantsten (m), träd/buskar/blommor (st) och häck (m), med à-priser.

### Fotorealistisk bild (2026-12-10)
- Knappen **📷 Fotobild** i 3D-vyn räknar fram en verklighetstrogen bild (3:2, 1600 eller 2560 px) från kameran som den står. Bilden räknas 160–400 varv och slås ihop: solen flyttas inom solskivan (mjuka skuggkanter), ett himmelsljus med skuggor flyttas över hela himlen (naturligt mörkare hörn, takfot och under träd) och kameran skakas en bråkdels pixel (mjuka kanter). Egen tonkurva och sRGB. Tar några sekunder; kan avbrytas och sparas som JPG.
- Ligger i `src/view3d/Photo.tsx` (`PhotoRenderer` inne i 3D-scenen, `PhotoDialog` för fönstret). Inga nya paket.

### Bilar i garage och på uppfart (2026-12-10)
- Ny möbelgrupp **Bilar**: liten bil, kombi, SUV, elbil, skåpbil och husbil med riktiga mått (går att ändra). Kaross, kupé med rutor, hjul, strålkastare och bakljus i 3D; syns i 3D även när möblerna är dolda och alltid på planritningen.
- Panelen kontrollerar (`src/model/cars.ts`): att bilen får plats i rummet, att det finns ca 50 cm bredvid för dörrarna och 30 cm framför/bakom, att den inte står i eller för nära en annan bil, och att garageporten är minst bilens bredd + 50 cm och 10 cm högre än bilen. Ute visas om den står på uppfarten.

### Flytta tekniken i teknikrummet (2026-12-10)
- Fördelarskåp, varmvattenberedare, elcentral, mätarskåp, ventilationsaggregat, värmepump (eller fjärrvärmecentral), utedel och golvvärmefördelare visas i planen med riktiga mått och kortnamn (FS, VVB, EL, MÄT, VENT, VP, UTE, GVF), och som lådor i 3D.
- Markera och dra: delen fäster mot närmaste vägg i rummet med framsidan inåt (mätarskåp och utedel mot fasaden, utåt); Alt flyttar fritt. Panelen kan vrida, vända, låsa den automatiska platsen och återställa (Delete återställer också). Flyttad teknik sparas i `house.equipment` och rör, kablar och kanaler dras från den nya platsen; delar som hänger ihop (t.ex. utedelen efter värmepumpen) följer med så länge de inte är flyttade själva.
- Kontroller (`src/construction/equipment.ts`): fritt utrymme framför för service (elcentral 80 cm, aggregat 70 cm, värmepump/fördelare/beredare 60 cm, golvvärmefördelare 50 cm) som visas grönt eller rött, krockar med annan teknik eller möbler, in i vägg, utanför huset, elcentral i våtrum, mätarskåp borta från fasaden och utedel inne i huset.
- VA och el räknas nu bara en gång per hus (minne), så att allt går snabbare.

### Dörr i serviceutrymmet (2026-12-10)
- Vanliga dörrar räknas med den yta dörrbladet sveper över när det öppnas (`doorSwings` i `src/construction/equipment.ts`). Slår en dörr i en teknikdel, eller upp i det fria utrymmet framför den, varnar panelen och serviceytan blir röd. Skjutdörrar och portar tar ingen plats.
- Den automatiska platsen undviker dörrar: slår en dörr i delen eller upp i serviceytan flyttas den till närmaste plats längs rummets väggar där dörren går fri, allt ryms i rummet och den inte står i annan tekniks eller möblers väg (`avoidDoors`). Teknik som användaren har flyttat själv rörs inte.

### Teknik på en annan våning (2026-12-10)
- Fördelarskåp, varmvattenberedare, elcentral, ventilationsaggregat och värmepump har ett val **Våning** i panelen. Delen flyttas till en ledig plats mot en vägg på den våningen, helst i ett teknik-, tvätt- eller förrådsrum, fri från dörrar, möbler och annan teknik (`freePlaceOn`). Beredaren följer med fördelarskåpet och värmepumpen med aggregatet om de inte är flyttade själva. Våningen sparas i `house.equipment[nyckel].floorId`.
- Rör, kablar och kanaler dras från den våningen: längs delens våning till ett schakt och upp (i taket) eller ner (i bjälklaget) till de andra våningarna. Matarkabeln, servisledningen, rören till utedelen och golvvärmens matning går upp eller ner vid tekniken. Golvvärmefördelaren på en våning ställer sig undan teknik som flyttats dit.

### Knäväggar och takkupor (2026-12-10)
- Översta våningen kan bli en **vindsvåning under snedtak** (bocken i fliken Våning). Långsidornas ytterväggar blir knäväggar (standard 1,2 m, går att ändra), gavlarna behåller sin höjd. Taket sätts på knäväggarna (`floor.knee`), innertaket följer snedtaket upp till ett plant tak i våningens höjd (`ceilingPieces`) och väggarna klipps mot taket i 3D. Våningshöjden gäller då innerväggarna.
- **Takkupa:** markera en knävägg och tryck "＋ Lägg till takkupa". Väggen bryts och mittbiten höjs (`wall.dormer`). Kupan får sadeltak (samma lutning som huset) eller pulpettak, egen gavel och sidor, hål i huvudtaket och vit insida. Fönster sätts i kupans vägg som vanligt. Varning om kupan blir för bred/hög för taket eller pulpettaket för flackt.
- Ett pulpettak på våningen under (t.ex. garage) hamnar under vindsvåningens takfot.

### Bättre grafik steg 1 – fel som syns (2026-12-10)
- Takbjälkar och nockbalk (limträ/stål med synliga balkar) låg i takets plan och lyste igenom pannorna som vita streck. Nu ligger de under råspont och läkt (70 mm), nockbalkens hörn sticker inte upp genom takfallen och bjälkändarna slutar innanför takkanten. Det sneda innertaket ligger på bjälkarnas överkant.
- Ytterväggar på alla våningar slutar under takytan, räknat på väggens yttersida (t.ex. garagets vägg stack upp genom släptaket vid takfoten).
- Vindsvåning: kanten mot det plana innertaket lyste igenom taket – snedtaket ligger nu 80 mm under takytan. Takkupans hål i taket har inga sprickor och kupans väggar har vit insida.
- Garageporten är tät: springorna mellan sektionerna är spår, dagsljuset lyser inte igenom.
- Väggens yta upp mot innertaket börjar en bit ner på väggen, så ingen ljus skarv syns vid väggens överkant.

### Bättre grafik steg 2 – taket (2026-12-11)
- Takets kanter räknas fram ur takytorna (`roofTrim` i src/model/rooftrim.ts), så det fungerar för alla taktyper, vinklar, släptak och takkupor: takfot, gavelkant (vindskiva), fri övre kant på pulpettak, nock och grat. Kanter mot ett annat tak (takkupa, tak mot en högre vägg, hål) får inga brädor eller rännor. Kanter i linje slås ihop.
- I 3D (src/view3d/RoofTrim.tsx): vita takfotsbrädor och vindskivor som döljer takets tunna kant, halvrunda nockpannor längs nock och grater, halvrunda hängrännor och stuprör. Stupröret går från rännans ände snett in till fasaden och ner till marken med en utkastare – eller till ett lägre tak. Ett rör per ränna, två om den är längre än 12 m. Rännor och rör är svarta, tegelröda eller galvade efter takets färg.
- Plåt runt skorstenen där den går ut genom taket.

### Bättre grafik steg 3 – fasaden (2026-12-11)
- Ny del src/view3d/Facade.tsx räknar fram fasadens detaljer ur väggar och öppningar och slår ihop dem till en geometri per material (snabbt även på stora hus).
- Fönster: fönsterbleck under fönstret ute, fönsterbänk inne (fönster med bröstning över 30 cm). Foder runt fönster och dörrar – ute bara på träfasad (panel), inne alltid. Formfönster och öppningar utan dörr får inget.
- Dörrar: handtag på båda sidor, på låssidan.
- Entrélampa utanför ytterdörrar på nedersta våningen. Den söker sig utåt från låssidan förbi sidoljus tills den hittar fri vägg, och två lampor hamnar aldrig bredvid varandra.
- Sockel (grå, 30 cm) längst ner på fasaden på nedersta våningen, med glapp vid dörrar och portar och rätt avslut i ut- och inåtgående hörn.
- Knutbrädor i utåtgående hörn på träfasad, från sockeln upp till väggens överkant. Tegel och puts får inga.
- Allt slutar under taket på samma sätt som väggarna (väggarnas takgräns räknas nu en gång och delas).

### Bättre grafik steg 4 – ljus och himmel (2026-12-11)
- Ny knapp i 3D-vyn (☀ 14:00 jun) med reglage för klockslag och månad samt snabbval Morgon, Mitt på dagen och Kväll. Valet sparas i webbläsaren, inte i huset.
- Solens läge räknas fram för Mellansverige (59° N, svensk tid med sommartid) och vrids efter var norr är (src/view3d/daylight.ts). Panelen säger var solen står och hur högt.
- Låg sol ger varmare och svagare ljus. Himlen (Sky) följer solen. Himmelsljuset och fyllnadsljuset dämpas i skymningen.
- När solen gått ner (kvällsläge): mörkblå himmel, svagt blåaktigt månljus, en tänd taklampa i varje rum (högst 24, de största först, src/view3d/NightLights.tsx) och lysande entrélampor med eget ljus. "Kväll" väljer första mörka klockslaget den månaden (kl. 23 i juni).
- Fotobild följer vald tid (kvällsbild blir mörk).

### Bättre grafik steg 5 – tomten (2026-12-11)
- Marken och ytorna på tomten har riktiga material som ritas fram i webbläsaren (GROUND_MATERIALS i src/model/materials.ts): gräs med fläckar och strån, grus, asfalt, täckbark i rabatter.
- Nytt material för ytor och gångar: Plattor (betongplattor), med egen rad och à-pris i materiallistan.
- Dis mot horisonten (fog). Marken går 400 m åt varje håll och tonar bort i himlens färg – ingen synlig kant. På kvällen är diset mörkt.
- Träd, buskar, häckar och blommor: lövverket har knöliga, mjukt rundade former med ljusare topp och mörkare undersida i stället för släta klot och lådor. Granen har våningar av grenar, lövträdet fler kronklumpar och en gren.
- Nytt trädgårdsföremål: Staket (spjälor), med meter och à-pris i materiallistan.

### Bättre grafik steg 6 – inomhus (2026-12-11)
- Golvlister och taklister (src/view3d/InteriorTrim.tsx) längs varje rums insida. Golvlisten har glapp vid dörrar och öppningar, och kanter mot räcken och zongränser får inga lister. Taklist bara där innertaket är plant i full höjd (inte under snedtak). Med "Väggar nere" visas bara golvlisten.
- Kvällsljuset använder elritningens taklampor – både de framräknade och de man ritat själv. Rum utan lampa får en i mitten. Ljuset delas mellan rummets lampor. Lampan sitter vid innertaket även på vindsvåningar.
- Speglar: två nya möbler, Spegel (över handfat) och Helkroppsspegel, med en riktig spegelbild av rummet (three.js Reflector).
- Dagsljus genom fönstren fanns redan: glas kastar ingen skugga, så solen ritar ljusfläckar på golvet. Fläckarna följer nu klockslaget.

### Bättre grafik steg 7 – möblerna (2026-12-11)
- Möblerna byggs fortfarande i koden (inga filer att ladda ner), men med fler och mjukare delar. 2D-symbolerna är oförändrade – detaljerna syns bara i 3D.
- Alla lådor i möblerna får rundade kanter i 3D (RoundedBoxGeometry, en liten avrundning efter storleken eller ett eget mått `r` per del).
- Soffor och fåtölj: ben i stället för svart sockel, mjuka sittdynor, ryggkuddar och rundade armstöd.
- Sängar: ben, mjuk madrass, täcke som hänger över kanterna, uppvikt kant och rundade kuddar.
- Köksskåp, överskåp, kyl/frys, diskmaskin, garderob, TV-bänk: luckor med springor och handtag (`doors()`). Byrå och nattduksbord: lådor med handtag (`drawers()`). Spis med ugnslucka, tvättmaskin med rund lucka (ny form `disc`).
- Bokhylla med hyllplan och böcker i olika färger. Stol med ryggstöd på stolpar. Krukväxt med lövverk. WC med rundad skål och fot.

### Bättre grafik steg 8 – fart (2026-12-11)
- 3D-vyn ritar bara om bilden när något ändras (`frameloop="demand"`) – förut ritades 60 bilder i sekunden även när inget rörde sig. I gå-läget ritas hela tiden. Texturer, himmelsljus och nattlampor säger till när de är klara (`onTextureReady`, `invalidate`).
- Tre bildlägen på knappen: Snygg → Mellan → Snabb. Mellan har himmelsljus och himmel men inga skuggor i hörnen (N8AO) och mindre skuggbild (2048).
- Skärpan begränsas: högst 1,5 × skärmens punkter i Snygg, 1,25 i Mellan och 1 i Snabb (viktigt på telefoner med många punkter).
- Varje möbel slås ihop till en kropp per material (mergeGeometries) – ungefär hälften så många saker att rita för möblerna.

### Taket: fönster vid knävägg och plåt (2026-12-12)
- Väggbitar som hamnar helt ovanför taket skärs bort i `wallBox` – förut blev de en platt vit remsa ovanpå taket.
- Fönster- och dörrpanelen varnar när öppningen når upp i taket i ett hörn (taktjocklek ca 250 mm inräknad).
- Plåt (`flash` i `rooftrim.ts`): i ränndalar (även där flyglars tak bara korsar varandra), där takkupans tak möter huvudtaket och längs kupans sidor med uppvik.
- Takbjälkar på nockbalk börjar ovanför takkupans öppning i stället för att gå igenom kupan.
- Rättat: ett lägre tak mot väggens utsida (uterum, lägre del) skar bort väggen och fönstren ovanför i 3D. `roofOverWall` i `roof.ts` räknar bara husets eget tak.

### Tak för hus med sneda väggar (2026-12-12)
- Ny `src/model/roofskew.ts`. Huset delas i flyglar som om de sneda hörnen vore rätvinkliga, sedan klipps takfallen mot husets riktiga form plus takfoten och väggarna byggs upp till taket. Används bara när minst en yttervägg är sned (`RoofModel.skew`) – rätvinkliga hus räknas exakt som förut.
- Hus som är vridna i ritningen får taket vridet lika mycket (`Wing.rot`). Valmat tak på hus med bara utåtgående hörn får samma lutning från varje vägg. En sned vägg i ett innerhörn får ett eget litet takfall med ränndalar.
- Takstolar, nockbalk och pelare kapas vid den sneda väggen. Notisen säger hur många som måste specialtillverkas.
- Hörnbitar i sneda vägghörn slutar under taket.
- Begränsningar: sektionsritningen skriver inte ut nocken på vridna hus. Valmat tak på hus med sneda väggar får förenklade takstolar.

### Småsakerna från grafikstegen (2026-12-12)
- Fönster, ytterdörrar och skjutdörrar av glas sitter långt ut i ytterväggen (karmen 45 mm innanför fasaden, `openingInset` i `build.ts`), med vita smygbrädor och djup fönsterbänk på insidan.
- Fönsterglas speglar trädgården, marken och himlen (`GlassEnv.tsx`: en rundbild från husets mitt med huset dolt, tas om när något ändras). Bara i Snygg och Mellan.
- Markens lutning (`house.slope`, `src/model/terrain.ts`): 0–20 % åt åtta håll, väljs under Hus. Huset och uppfarten står på en plan yta. Träd, staket och häckar följer marken, och gå-läget också. Grund, mängder och ritningar räknar med plan mark.
- Staket får fler spjälor och stolpar när det blir längre. Kontorsstol, braskamin, badkar och dusch ombyggda. Stjärnor på natthimlen.
- Takstolar (alla sorter) kortas vid takkupor, med en notis om avväxling.
- Rättat: hälften av listerna och fodren var vända ut och in och flimrade mot väggen (gav prickar och hack). Hörnbrädor på låga delar stack upp genom taket (ljusa pricken på Vårt hus).
- Fart: väggbitar, karmar, dörrar och trappsteg slås ihop till en kropp per material (`MergedBoxes`). Mjukare kanter (MSAA) i Snygg och Mellan.

### Sol och skugga över dagen (2026-12-12)
- **Solfilm** (`src/view3d/SunFilm.tsx`): "Spela upp dagen" under solknappen i 3D. Klockan går från soluppgång till solnedgång på 10–20 sekunder, med paus och reglage. "Spara film" ger en videofil (MP4 där webbläsaren kan, annars WebM) med klocka, husnamn och månad i bilden.
- **Soltimmar** (`src/ui/SunDialog.tsx`, räknas i `src/model/sun.ts`): öppnas under solknappen i 3D eller under Hus. Per månad: timmar och klockslag för varje rum, altaner, plattor och uteplatsen, och en solkarta över marken runt huset. Klick på kartan sparar uteplatsen (`house.sunSpot`). Appen föreslår den soligaste platsen nära huset.
- Räknas med siktlinjer mot solen: tak, ytterväggar, balkonger, träd, häckar, bilar och markens lutning skymmer. Solen räknas från 3° över horisonten. Ett rum har sol när den når in genom minst en tredjedel av något fönster.
- Kontrollerat mot 3D-modellen med strålar: 98 % lika i 1 270 slumpade punkter (resten vid kanter).
- Inte med: grannhus, skog utanför tomten, moln, sol genom uterum eller via innerfönster. Lövträd räknas som täta även på vintern.

### Tomt och situationsplan (2026-12-13)
- **Tomtgränsen** (`house.plot`, räknas i `src/model/plot.ts`): verktyget Tomt → "Tomtgräns". Klicka i hörnen och stäng på första hörnet, med dubbelklick eller Enter. Dra i hörn och linjer, dubbelklicka för att lägga till eller ta bort hörn. Under Hus går det även att skapa en rektangulär tomt runt huset och vrida tomten 1° eller 5° i taget. Ritas i `src/editor/PlotLayer.tsx`.
- **Avstånd till gränserna:** kortaste avståndet från väggarnas utsida (alla våningar ovan mark) till varje tomtsida. De visas i ritytan när Tomt-verktyget är valt och i panelen med väderstreck. De blir röda när huset står närmare än minsta avståndet (4,5 m om inget annat anges).
- **Byggnadsarea (BYA):** husets yta sett uppifrån, med våningar som sticker ut, utan innergårdar. Den räknas i rader om 5 cm, så att överlapp bara räknas en gång. Den jämförs med detaljplanens byggrätt, som anges i m² eller i % av tomten. Varningar (utanför tomten, för nära, för stor byggnadsarea) finns i panelen och i Resultat.
- **Situationsplan** (`src/drawing/site.ts`): första bladet i Ritningar när tomtgränsen finns. Bladet visar takets delar, streckat fasadliv, uppfarter, träd och bilar, tomtgränsen med sidlängder, avstånden i meter, fastighetsbeteckningen och en norrpil. Skalan väljs bland 1:200–1:2000. I titelrutan står tomtarea, BYA och byggrätt. Bladet påpekar att situationsplanen till bygglovet ska ritas på kommunens nybyggnadskarta.
- **3D:** tomtgränsen syns som ett smalt band på marken som följer lutningen, med en gränspinne i varje hörn (`src/view3d/PlotLine.tsx`).
- Inte med: nybyggnadskartan själv (höjder, ledningar, grannhus), avstånd till gata, högsta nockhöjd och prickmark.

### Undervalen under verktygsraden (2026-12-13)
- Raden med verktygets underval (väggtyp, dörrsort, grund, tomt och material) ligger nu direkt under verktygsraden i stället för längst ner i ritytan (`src/editor/ToolOptions.tsx`, visas från `App.tsx`). Valen börjar under det valda verktyget, så långt det får plats, och en liten pil pekar upp mot knappen. När verktygsraden är utrullad på smal skärm och knappen inte syns visas ingen pil.

### Budget och månadskostnad (2026-12-13)
- Ny flik **Budget och månadskostnad** i Resultat (`src/ui/BudgetTab.tsx`, räknas i `src/result/budget.ts`, val i `house.budget`).
- **Engångskostnader:**
  - Huset enligt kalkylen, tomten (skrivs in), lagfart (1,5 % + 825 kr) och pantbrev (2 % av nytt pantbelopp + 375 kr, minus pantbrev som redan finns).
  - Arkitekt och konstruktör, nybyggnadskarta och utstakning, bygglov, kontrollansvarig, anslutning av VA, el och fiber, byggström och bodar.
  - Trädgård utöver kalkylen, vitvaror och flytt, ränta under byggtiden (halva lånet uttaget i snitt under byggtiden) och reserv (10 % av bygget och avgifterna).
  - Förslagen går att ändra (blått = eget belopp, tomt fält = tillbaka till förslaget). Vissa poster kan väljas bort.
- **Lånet:** kontantinsats (förslag: minst 10 % enligt bolånetaket från 1 april 2026), ränta (förslag 3,5 %) och husets värde. Appen räknar belåningsgrad och amorteringskrav (2 % över 70 %, 1 % över 50 %). Den varnar om kontantinsatsen är för liten.
- **Per månad:**
  - Ränta, ränteavdrag (30 %, 21 % över 100 000 kr per år) och amortering.
  - Drift: energin från husets energiberäkning (fjärrvärme ca 1 kr/kWh, annars elpriset), hushållsel, elnät, vatten och avlopp, sopor, försäkring, sotning med eldstad, sparande till underhåll (100 kr/m²) och fastighetsavgift (0 kr de första 15 åren).
  - Summan visas med och utan amortering.
- Budgeten finns med i Skriv ut / PDF. Ventilationslagret lämnar nu köpt energi per år (`LayerResult.energy`).
- Inte med: skuldkvot mot inkomst och bankens kvar att leva på-kalkyl, olika räntor för olika delar av lånet, och kalkylen för ett typhus.

### Kontroll av planlösningen (2026-12-14)
- `src/model/plancheck.ts` räknar fram anmärkningar ur ritningen (sparas inte, cachas per hus). Visas under **Hus** (`src/ui/PlanCheckSection.tsx`), som markeringar på ritningen (`src/editor/PlanCheckLayer.tsx`, "Visa på ritningen") och under Resultat → Att kontrollera (källa "Planlösningen").
- **Att ta sig mellan rummen:** graf över dörrar, öppningar, zongränser och trappor. Rum utan väg in, och rum som bara nås genom sovrum, badrum, wc eller klädkammare (klädkammare via sovrum och badrum i sovrum är okej om det finns ett annat badrum/wc).
- **Trånga passager:** rutnät 5 cm per fysiskt rum (zongränser borttagna), avstånd till väggar, trappor, trapphål och möbler (inte mattor, stolar, överskåp, speglar). Bredaste vägen mellan rummets dörrar och trappor; smalaste stället mäts exakt tvärs över. Under 60 cm = se över, under 80 cm = tips. Möbel i vägen för en dörr.
- **Dörrar:** dörrbladets svep mot möbler, väggar och andra dörrar.
- **Plats framför möbler:** strålar från framsidan (sängar: långsidorna som inte står mot vägg). Kök 1,2 m/minst 1 m, garderob/bad 70 cm, säng 60 cm.
- **Dagsljus:** fönsterglas (karmmått minus karm och bågar, glasade skjutdörrar) minst 10 % av golvarean i vardagsrum, kök, sovrum, kontor och namngivna Övrigt-rum ≥ 7 m² (BBR 6:322). Öppen planlösning räknas som ett rum.
- **Brand:** sovrum utan fönster som går att ta sig ut genom (fri öppning ≥ 0,5 × 0,6 m, summa ≥ 1,5 m, underkant ≤ 1,2 m) eller dörr ut.
- **Ljud:** sovrum vägg i vägg med tvätt, teknikrum eller garage, eller under tvätt/teknik.
- **Förvaring:** garderob i sovrum (eller klädkammare intill), garderob/klädkammare vid entrén, något förråd i huset. Kräver att huset är möblerat.
- **Tillgänglighet (entréplanet):** vändyta Ø 1,3 m nåbar med 80 cm passage i kök, vardagsrum, något sovrum och något badrum/wc; dörr ≥ 9M dit; ytterdörr 10M; wc/badrum på varje våning med sovrum.
- Drömhuset ca 0,1 s. Räknas om 0,4 s efter sista ändringen och inte under pågående drag.

### Jämför två varianter (2026-12-14)
- Ny flik **Jämför varianter** i Resultat (`src/ui/CompareTab.tsx`, räknas i `src/result/compare.ts`). A är det hus som är öppet, B väljs i en lista: senast sparade versionen av samma hus (förvalt när huset finns på servern), ett annat hus på servern eller en husfil från datorn. Valet av B gäller tills sidan laddas om.
- **Spara som ny variant …** sparar det öppna huset som ett nytt hus på servern med namnet "… – variant N" och väljer originalet som B. `saveHouse` tar nu ett namn på kopian och ger tillbaka det nya id:t. `fetchHouse` hämtar ett hus utan att öppna det.
- **Byt till B** öppnar B (frågar om osparade ändringar), och det hus man kom från blir B.
- Tabell med A, B och skillnaden (grönt = bättre för A, rött = sämre, svart = bara annorlunda; "samma" när talen är lika avrundade): boyta, byggnadsarea, våningar, rum, sovrum, badrum/wc, fönster, dörrar, kalkyl, kr/m², hela budgeten, lån, månadskostnad med och utan amortering, byggtid, köpt energi, primärenergital, anmärkningar på planlösningen och varningar.
- Kostnad per del av bygget där varianterna skiljer, rum som är nya, borttagna eller har ändrad storlek (paras på våning och namn), och planerna bredvid varandra i samma skala med de ändrade rummen markerade i gult.
- Budgeten räknas med varje variants egna val för tomt, lån och avgifter. Ventilationslagret lämnar nu även primärenergitalet (`energy.ep`, `energy.epLimit`).

### Höjder på tomten (2026-12-15)
- **Markmodellen** (`src/model/terrain.ts`) är omgjord: den befintliga marken är ett plan med vald lutning genom husets mitt (planar ut 40–60 m bort). Huset och uppfarterna står på en plan yta (2 m utanför), och slänter 1:2 går ut tills de möter den befintliga marken. `terrain()` ger ny mark (`at`, `profile`), befintlig mark (`natural`, `naturalAt`), var slänterna slutar och om huset är i suterräng.
- **Val under Hus** (`src/ui/SlopeSection.tsx`, sparas i `house.slope`, typ `SlopeSettings`):
  - Lutning 0–25 % och riktning.
  - **Huset i backen:** plan yta eller suterräng.
  - **Den plana ytan mot befintlig mark:** ±1,5 m; 0 = mitt i backen, alltså ungefär lika mycket schakt som fyllning.
  - **Golvets höjd över havet:** valfritt.
  - Panelen visar hur mycket som grävs bort, fylls på, köps in eller körs bort, och hur långa slänterna blir.
- **Suterräng** (kräver en källare): marken ligger på källarens golvnivå vid källarens vägg nedför och i höjd med entréplanet uppför, och sluttar längs gavlarna. Mätt från källarens egen kontur.
- **Grund** (`foundation.ts`):
  - Ny grupp *Mark och schakt*: schakt för den plana ytan, fyllning med egna massor, inköpt krossmaterial, bortforsling och slänter med matjord och gräsådd (med priser).
  - Varning när plattan står på mer än 0,5 m fyllning, och tips om långa slänter, suterräng på brant tomt, ytvatten uppför och dränering.
  - Källarens schaktdjup räknas från markens medelhöjd runt källaren.
- **Fasader:** marklinjen följer lutningen längs fasaden (4 m ut åt sidorna), den befintliga marken ritas streckad med texten "befintlig mark", och det som ligger under marken döljs. Källarväggar som syns i suterräng ritas som vanliga väggar med fönster och dörrar, och bara delen under marken streckas.
- **Sektioner:** ny och befintlig mark utanför huset.
- **Situationsplan:** den befintliga markens höjdkurvor var 0,5 m (1 m om tomten lutar mer än 8 m), markhöjder i tomtens hörn och golvets höjd i huset.
- Höjderna på ritningarna anges i meter över havet när golvhöjden är ifylld (`levelLabel` i `src/drawing/ground.ts`).
- **Förenkling:** marken räknas i ett tvärsnitt längs lutningen. Den plana ytan och slänterna går rakt tvärs över, och mängderna räknas med den plana ytans bredd.

### Bankens kalkyl: kvar att leva på (2026-12-15)
- Ny del längst ner i fliken **Budget och månadskostnad** (`src/ui/KalpSection.tsx`, räknas i `src/result/kalp.ts`, val i `house.budget.kalp`).
- **Hushållet:** 1–2 vuxna, 0–5 barn och 0–3 bilar.
- **Inkomster:** lön före skatt per vuxen. Nettolönen uppskattas med 2026 års regler: grundavdrag, jobbskatteavdrag (högst 53 147 kr), statlig skatt över skiktgränsen 643 000 kr, begravningsavgift och public service-avgift. Kommunalskatten är 32,38 % som förslag. Den egna nettolönen från lönebeskedet kan skrivas in i stället. Barnbidraget räknas med (1 250 kr per barn och flerbarnstillägg).
- **Levnadskostnader:** schablon som går att ändra: 10 000 kr för första vuxna, 7 500 kr för andra, 3 800 kr per barn och 3 500 kr per bil. Den bygger ungefär på Konsumentverket och bankernas schabloner.
- **Boendet med kalkylränta** (förslag 7 %): ränta efter ränteavdrag, amortering enligt kravet, och driften utan hushållsel och vatten (de ingår i levnadskostnaderna). Därtill andra lån.
- **Resultat:**
  - Kvar att leva på per månad, med grön eller röd text.
  - Skuldkvoten (alla lån delat med årsinkomsten före skatt), med varning över 5,5.
  - Största lån som kalkylen klarar, största lån med skuldkvot 5,5, och bolånet som behövs.
- Inte med: CSN och underhållsbidrag som egna rader (läggs in under andra lån), olika schabloner per bank, (utskriften i Skriv ut / PDF lades till samma dag: en egen del under budgeten när lönerna är ifyllda).

### Trappor i kontrollen av planlösningen (2026-12-15)
- Ny grupp **Trappor** i Kontroll av planlösningen (`src/model/plancheck.ts`).
- **Steghöjden:** varning om den är över ca 190 mm.
- **Stegdjupet:** varning om det är under 250 mm i gånglinjen (Boverkets riktvärde inomhus).
- **Bekvämlighetsregeln:** 2 × steghöjd + stegdjup ska ligga mellan 600 och 630 mm. Brant ger en varning, flack ett tips.
- **Bredden:** varning under 80 cm och tips under 90 cm.
- **Spiraltrappor:** tips om diametern är under 140 cm, varning om takhöjden under varvet ovanför är under 2,0 m, och tips om spiraltrappan är enda vägen upp till sovrummen.
- **Öppna steg** utan sättsteg: tips om det är mer än 10 cm mellan stegen och barn kan vistas där.
- **Fri yta vid trappan:** varning om det är mindre än 80 cm framför nedersta steget, eller där trappan kommer upp. Det mäts med tre strålar mot väggar och möbler.
- **Dörrar:** varning om en dörr slår upp precis framför nedersta eller översta steget.
- Takhöjden över trappan kontrolleras inte. Väggar ovanför trappan får automatiskt en öppning (`stairpass.ts`), så det blir alltid minst 2,1 m.
- I era hus hittas följande:
  - **Drömhuset:** de öppna stegen.
  - **Vårt hus:** trappan börjar 25 cm från ytterväggen och kommer upp 50 cm från en vägg.

### Åtgärda-knapp i kontrollen av planlösningen (2026-12-15)
- **Vilka anmärkningar får knappen:** anmärkningar som gäller en möbel eller en dörr får en knapp under sig: **Prova att flytta möbeln**, **Prova att vända dörren** eller båda. Det gäller:
  - en dörr som slår i en möbel, en vägg eller en annan dörr
  - en möbel som står i vägen för en dörr
  - trånga passager
  - för lite plats framför en möbel
  - en möbel eller dörr vid trappans början och slut
- **Koppling i koden:** `PlanIssue.fix` säger vilka möbler och dörrar som får ändras (`src/model/plancheck.ts`).
- **Sökningen** finns i `src/model/planfix.ts`:
  - **Flytt:** möbeln flyttas längs sina egna axlar 10–80 cm.
  - **Följe:** mindre möbler som står tätt intill följer med, till exempel nattduksbord och stolar.
  - **Var möbeln får stå:** den måste rymmas i samma rum, utan att överlappa andra möbler eller trappan.
  - **Dörrar:** vänds åt andra hållet, och/eller gångjärnen flyttas till andra sidan. Ytterdörrar får bara gångjärnen flyttade, så att de fortsätter slå utåt.
  - **Ordning:** de minsta ändringarna provas först. En dörr "kostar" som en flytt på 45 cm.
  - **Kontroll:** varje förslag kontrolleras med hela kontrollen för våningen och grannvåningarna, högst 40 försök. Förslaget godtas bara om anmärkningen försvinner och summan av anmärkningar blir mindre, där en varning väger tyngre än ett tips.
- **Efter klicket:** ändringen görs som ett vanligt ångra-steg, och en ruta säger vad som flyttades.
- **Resultat i Drömhuset:**
  - **Wc:n:** gick att flytta 10 cm.
  - **Sängen:** gick inte att lösa, eftersom en flytt skulle ge en trång passage vid dörren på andra sidan.
  - **Påhittade byråer framför dörrarna:** gav rätt förslag.

### Färdiga 3D-möbler (2026-12-17)
- **Modellerna:** 13 modeller från Poly Haven (CC0, 1k-texturer, ungefär 15 MB) ligger i `public/modeller/`. Licensen står i `LICENS.txt`.
- **Kopplingen:** typerna kopplas till modellerna i `src/model/furnmodels.ts` (`FURN_MODELS`). Där finns också modellens egna mått, vridning och en kort stilbeskrivning.
- **Typer med modell:**
  - soffa3 och soffa2
  - fåtölj, soffbord och bokhylla
  - matbord och stol
  - skrivbord och nattduksbord
  - nya typer: runt soffbord, sidobord, hylla med lådor och bistrogrupp (ute)
- **De nya typerna** har också enkla versioner byggda i appen.
- **I 3D-vyn** (`src/view3d/FurnitureModel.tsx`):
  - **Laddning:** `useGLTF` laddar modellen först när möbeln står i huset.
  - **Placering och mått:** modellen vrids rätt, ställs på golvet och sträcks till möbelns bredd, djup och höjd.
  - **Vald möbel:** markeras med en blå ram.
  - **Under laddningen, och om laddningen misslyckas,** visas den enkla möbeln (`ModelBoundary`).
- **I panelen:**
  - **Utseende i 3D:** Verklighetstrogen (standard) eller Enkel (`Furniture.look = 'enkel'`).
  - **Knappen Modellens mått** ger modellen dess egna proportioner.
  - **Färgen** gäller bara den enkla möbeln.
- **Byrån** behåller den enkla modellen. Poly Havens lådmöbel är 1,9 m hög och blev i stället "Hylla med lådor".
- **Saknas hos Poly Haven:** moderna sängar, kök och badrum, så de är byggda i appen som förut.
- **Stilen:** flera modeller är klassiska eller slitna, till exempel chesterfieldsoffan, det snidade nattduksbordet och den grå bokhyllan.
- **I Drömhuset** visas de fyra nattduksborden nu som modellen.

## 2026-12-17 – Detaljplanens regler

- **Nytt i `src/model/detaljplan.ts`:**
  - `heights(house)` räknar medelmarknivån (marken vid husets hörn i snitt), nockhöjden (takets högsta punkt), totalhöjden (med skorsten), antal våningar ovan mark och takvinkeln.
  - `prickPolys(house)` gör prickmarken till remsor längs valda sidor av tomtgränsen, klippta till tomten.
  - `planRuleWarnings(house)` ger varningar, som syns under Tomten och i Resultat (källa "Detaljplanen").
  - `planRuleLines(house)` ger raden till situationsplanen.
- **Plot** har fått `maxNock`, `maxTotal`, `pitchMin`, `pitchMax`, `maxFloors` och `prick: {side, depth}[]`. Tomma fält betyder att detaljplanen inte säger något.
- **Panelen (Hus → Tomten → Detaljplanen):** fält för höjderna, takvinkeln och våningarna, husets egna värden (rött om de är för höga) och en lista med prickmark.
- **Ritytan och situationsplanen** visar prickmarken prickad. Situationsplanen har en rad med husets höjd och vad planen tillåter.
- **Inte med:** prickmark i 3D, fritt ritad prickmark och byggnadshöjd (PBF:s mätregel mot fasaden).

## 2026-12-17 – Riktiga material och himmel (grafik steg 9)

- **Material:** 16 fotograferade material från Poly Haven (CC0) i `public/texturer/<namn>/`. Varje material har färg (`farg.jpg`), relief (`relief.jpg`, OpenGL-normalbild) och `arm.jpg` (skuggor i skrymslen, grovhet och metall).
  - `src/view3d/pbr.ts` kopplar appens material-id till bilderna, med hur stor yta en bild täcker (mm).
  - Material med `tint` färgas om så att medelfärgen blir appens egen färg. Därför räcker en bild för all träpanel (vit, faluröd, gul, grå, svart), för puts och för svarta betongpannor.
  - `threeMaterial` i `materials3d.ts` använder bilderna bara i snygg bild (`setPbr` från 3D-vyn). Våningarna byggs om när kvaliteten ändras.
  - Plåt, takpapp, kakel, tapeter, matta, schackrutigt och målade väggar har kvar appens egna bilder.
- **Himlar:** 4 himlar (4k HDR) i `public/himlar/`, via `src/view3d/skies.ts`.
  - Himlen väljs efter solens höjd (under 10° solnedgång, under 30° morgon och eftermiddag, annars dag med moln) eller mulet.
  - Den används som bakgrund och som himmelsljus.
  - Himlen vrids så att solen i bilden står där 3D-vyns sol står. Den ljusaste punkten i bilden letas fram när den laddas.
  - På natten visas stjärnhimlen som förut.
- **Väder:** knapparna ☀ Sol och ☁ Mulet i tidspanelen (bara snygg bild). Mulet ger svag sol och mer himmelsljus.
- **Inte i git:** bilderna (ca 170 MB) ligger inte i git. De hämtas med `node scripts/hamta-texturer.cjs public`, och licensen står i `public/LICENS-texturer-himlar.txt`. Docker-bygget tar med dem från mappen.

## 2026-12-17 – Omgivning (grafik steg 10)

Gäller bara snygg bild. Mellan och Snabb ser ut som förut.

- **Träd, buskar och häckar** (`src/view3d/Trees.tsx`) byggs i koden i stället för klot och kottar. Det gäller lövträd, fruktträd, gran, buske, liten buske och häck.
  - **Lövträd:** stam och grenar med bark (Poly Haven bark_brown_02). Kronan är 5–8 klumpar vid grenarnas ändar, med 900–10 000 lövkort (ambientCG LeafSet024, 3 × 3 blad i bilden).
  - **Gran:** våningar av barrkvistar (LeafSet019) som blir kortare uppåt, med sidokvistar och bark från pine_bark.
  - **Buskar och häckar:** löv i skalet, och en mörk kärna inuti så att man inte ser igenom.
  - **Fruktträd** har röda frukter.
  - **Varje växt blir lite olika** (slumptal efter id), och löven har riktiga skuggor (`customDepthMaterial` med lövens genomskinlighet).
- **Grässtrån** (`GrassBlades` i `src/view3d/Nature.tsx`): ungefär 110 000 strån upp till 28 m från huset, glesare utåt. De står inte där huset, uppfarten eller plattorna ligger, och de följer markens lutning. De lyses upp som marken från båda sidor.
- **Skogskant** (`ForestRing`): ungefär 2 600 träd 70–180 m bort med ojämn kant, 60 % granar.
  - Träden är bilder (`treeImpostor`) som appen själv tar av två granar och två lövträd byggda som ovan. Bilderna sätts på två korslagda skivor, och ljuset är inbakat och mörkare i skymningen.
  - Tills bilderna är klara visas enkla former.
- **Uppmätt fart:** ungefär 32 bilder per sekund i förhandsvisningen med Drömhuset och sex växter.

## 2026-12-17 – Fotoläge med verkligt ljus (grafik steg 12)

- Fotobild har ett nytt val: **Ljus: Verkligt ljus** (förvalt) eller **Snabbt** (som förut).
- **Verkligt ljus** (`src/view3d/pathtrace.ts`) använder three-gpu-pathtracer 0.0.31 (MIT). Ljusstrålar följs med upp till 6 studsar, så solljus genom fönstren lyser upp rummen och glas och blanka ytor speglar omgivningen.
  - Biblioteket kräver **WebGPU** och laddas först när en bild räknas fram. Det har en egen ritare (`WebGPURenderer`) men samma scen som 3D-vyn.
  - three-mesh-bvh 0.10.1 ligger i roten, medan drei har kvar sin egen 0.8.3. Därför finns `.npmrc` med `legacy-peer-deps=true`, och den kopieras in i Docker-bygget.
- **Himlen blir ljuskälla.** Solen tas bort ur himmelsbilden (`skyWithoutSun`: allt över 1,5 × de ljusaste molnen dämpas), eftersom solen redan finns som eget ljus på rätt plats för vald tid.
  - Halvklotsljus och andra hjälpljus släcks under beräkningen.
  - Material i `userData.ptMaterial` byts in. Skogens bilder blir då vanliga belysta material, och bilderna läses ut till `DataTexture` så att båda ritarna kan använda dem.
- **Automatisk exponering:** medelljuset (geometriskt) mäts på en liten kopia och lyfts mot 0,16, upp till 80 gånger.
  - Är bilden mörk (inomhus) räknas upp till 4 gånger fler varv.
  - `clampIndirect` = 4 dämpar enstaka ljusa prickar.
- **Utan WebGPU eller på natten** (ingen fotograferad himmel) används det snabba sättet, med en förklaring.
- **Uppmätt i den dolda förhandsvisningen** (RTX, Chrome):

  | Bild | Tid |
  |---|---|
  | 900 × 600, 128 varv utomhus | ungefär 15 s |
  | 1500 × 1000, 128 varv | ungefär 2 min |
  | Inomhus, 512 varv | 85 s, fortfarande lite kornigt |
- **Brusfilter** (samma dag): Intel Open Image Denoise via `oidn-webgpu` 0.7.1 (MIT) och `OIDNDenoiser` i three-gpu-pathtracer.
  - Filtrets inlärda värden ligger i `public/oidn/rt_hdr_alb_nrm_small.tza` (0,6 MB, Apache 2.0) och använder ytornas färg och riktning.
  - Inomhus räknas nu högst 2 gånger fler varv. Vardagsrummet tog 52 s i den dolda förhandsvisningen och blev slätt.
  - Om filtret inte går visas den korniga bilden.

## 2026-12-17 – Detaljer på huset: taket med riktig form (grafik steg 11)

Gäller snygg bild. Mellan och Snabb har kvar den plana takytan.

- `src/view3d/roofProfile.ts` bygger takytorna med form. Varje takyta delas i ett rutnät i takets plan, med brytlinjer där formen ändrar lutning. Rutorna klipps mot takytan (Sutherland–Hodgman), lyfts längs takets normal och slås ihop för mjuka normaler.
  - **Betongpannor:** varje rad är 333 mm med en 30 mm tjock nederkant, som ligger på raden under och kastar skugga. Bilden (roof_tiles) är nu 4 m stor, så att dess 12 rader hamnar exakt på pannraderna.
  - **Tegelpannor:** en mjuk våg (22 cm, 22 mm hög), eftersom bildens rader är ojämna.
  - **Falsad plåt:** falsarna står upp 30 mm var 60:e cm, på samma ställen som i bilden.
  - **Takpapp** är plan som förut.
- Bilden på taket ligger likadant som förut (samma bildaxlar). Formen syns i takfoten, vid gaveln, i skuggorna och i fotoläget.
- Det mesta av fasadens detaljer fanns redan: fönsterbleck, foder, sockel, knutbrädor, takfotsbrädor, vindskivor, nockpannor, hängrännor och stuprör.
- **Kvällsbilder** (samma dag): när det är mörkt ute (`night` ≥ 0,5) används en egen natthimmel i fotoläget i stället för den fotograferade himlen.
  - Natthimlen (`nightSky`, 128 × 64) är mörkblå uppe, ljusare vid horisonten och nästan svart under. Månen är det svaga riktade ljuset.
  - Punktljusen, alltså rummens lampor och lampan vid entrén, får lysa. Lampkuporna lyser också.
  - Exponeringen siktar på ett mörkare medelljus på kvällen (0,03 i stället för 0,16).
  - Provat med Drömhuset kl. 18 i december: varma fönster och entréljus utifrån, varmt lampljus inne.

## 2026-12-17 – Pardörr (dubbel dörr)

- Slagdörrar kan ha två dörrblad (`Opening.leaves = 2`).
  - Verktyget **Dörr** har ett nytt val, **Pardörr**, som sätter ut en dörr på 1,4 m (`PARDORR` i `defaults.ts`).
  - På en markerad dörr finns valet **Dörrblad: Ett / Två (pardörr)**. Två blad gör dörren minst 1,2 m bred, och Byt gångjärn döljs.
- **Ritningen** (editorn och PDF/DXF): två blad från var sin karmsida, med var sin båge in mot mitten.
- **Fasadritningen:** skarv på mitten och ett handtag på varje blad.
- **3D:** två dörrblad med 6 mm springa och handtag vid mitten, inne och ute.
- **Kontrollen av planlösningen:** svepet räknas för båda bladen, med halva bredden var.
- **Materiallistan:** egna rader och priser.

  | Rad | Material | Arbete |
  |---|---|---|
  | Ytterdörr, pardörr | 45 000 kr | 6 000 kr |
  | Innerdörr, pardörr | 8 000 kr | 3 500 kr |

## 2026-12-17 – Snabba fel i 3D (från rundturen)

- **Gräs:** grässtråna undviker nu också grundplattor som sticker ut utanför väggarna, till exempel entréplattan (`Nature.tsx`).
- **Väggändar:** innerväggar förlängs 1 mm mindre i ändarna (`build.ts`). Då hamnar väggänden inte i samma plan som grannväggens sida, och tvättstugans kakel flimrar inte längre fram som en rand i rummet bredvid.
- **Upprepade mönster:** tak, gräs, grus och asfalt i Snygg har mjuka ljusare och mörkare fläckar (`macro` i `pbr.ts`, `antiTile` i `materials3d.ts`). Då syns det inte på håll att bilden upprepas i ett rutmönster.
- **Garageporten** var inget fel. Linjerna såg sneda ut på grund av perspektivet.

## 2026-12-17 – Ledstång och räcke i trappor (3D)

- Trappor har ledstång och räcke i 3D (`stairRailing` i `build.ts`). De följer trappans långsidor, där vangstyckena sitter, och höjden följer lutningen 0,9 m över stegens framkant.
- **Mot en vägg:** en sida som ligger inom 12 cm från en vägg får en ledstång på konsoler.
- **Öppen sida:** handledare och spjälor med högst 10 cm mellanrum, eller glas. Det finns stolpar vid vilplanets hörn och en startstolpe vid nedersta steget.
- **Spiraltrappor:** de får en handledare över räckesspjälorna.
- **Valet** finns i trappans panel: `Stair.railing` = spjälor (standard), glas eller inget. Väljer man inget varnar panelen enligt BBR.
- **Inte med än:** räcket syns inte på 2D-ritningarna, och vilplanets räcke gör ett hopp på en steghöjd mot nästa lopp.

## 2026-12-17 – Kakel och klinker i våtrum (3D)

- Badrum, wc och tvätt som saknar egna materialval får i 3D ljus klinker på golvet och vitt kakel på väggarna (`roomDefaultMats` i `materials.ts`).
- Rumspanelen visar kaklet som förval. Golvets förval heter "Standard för våtrum".
- Väljer man ett eget material gäller det som förut.
- I 2D-planen har våtrummen kvar rumstypens färg.

## 2026-12-17 – Ljusare rum inomhus (3D)

- Kameran vänjer sig vid ljuset (`EyeAdapt` i `View3D.tsx`). När kameran är innanför husets väggar och under taket höjs exponeringen till 1,75 på dagen. Ute är den 1,0. Övergången är mjuk, ungefär en halv sekund.
- På natten höjs exponeringen inte, eftersom lamporna lyser upp rummen.
- Ljuset i scenen ändras inte, så utsidan ser ut som förut. Fotoläget med verkligt ljus har sin egen exponering.

## Bjälklagets kant över högt rum (2026-12-17)
- Där en vägg på en övre våning inte står på någon vägg under (t.ex. plan 2:s gräns mot den höga delen av vardagsrummet) förlängs väggen ner genom bjälklaget i 3D. Förut stod en ca 30 cm hög springa öppen, och genom den syntes rummen på plan 2.
- En vägg på en övre våning som vetter mot ett högt rum under får det rummets väggfärg i stället för vit standardfärg.
- Väggbiten genom bjälklaget hoppas över där en trappa från våningen under går upp, så att trappan har fri höjd.
- Stommen: kantbalken längs bjälklagets ytterkant bryts där en trappa går upp genom kanten (förut gick den tvärs över trappan där plan 2 slutar mitt i trapphålet). Syllen i en vägg på övervåningen kapas också där trappan kommer upp genom väggen.

## Dagsljus genom fönstren inomhus (2026-12-17)
- När man står inne i ett rum (läget Snygg) lyser fönstren i rummet in ett mjukt dagsljus snett ner mot golvet (`src/view3d/WindowLight.tsx`). Himlens ljus, plus lite varmare ljus från fönster som solen lyser in genom. Mulet väder ger bara himmelsljus, och på kvällen är det släckt.
- Högst 4 ljus åt gången: fönster tätt intill varandra på samma vägg slås ihop till ett ljus. Ett fast antal ljus används hela tiden, så att materialen inte behöver byggas om när man går mellan rummen.
- Provat med ytljus (RectAreaLight), men de gjorde bilden mer än dubbelt så långsam. Strålkastarljusen kostar ungefär en tredjedel extra.

## Småsaker och Inred rummen (2026-12-18)
- 15 nya modeller från Poly Haven (CC0, 1k, `public/modeller`): krukväxter, golvväxt, kalatea, tre tavlor, böcker, två vaser, korg, soffkuddar, skål, väggklocka och taklampa. Ny kategori **Småsaker och dekor** (`dekor`) i möbellistan, plus en gardin byggd i koden.
- `Furniture.z` = höjd över golvet (tavlor, klocka, saker på bord och byråar), fält i panelen. `FurnDef.lift` ger standardhöjden, `decor` gör att kontrollen av planlösningen inte ser saken som hinder.
- `FurnModel.nodes` väljer en variant i filer med flera växter bredvid varandra, `pot` bygger en kruka i appen för växter utan kruka. Tavelglaset (metalliskt i filen, blev svart) ersätts med nästan osynligt glas.
- `src/model/decorate.ts` + knappen **Inred rummen** under fliken Våning: kuddar i soffan, korg intill, tavla ovanför soffa och säng, vas eller liten växt på nattduksborden, skål och matta vid soffbordet, vas på matbordet, böcker på byrå/tv-bänk/skrivbord, en växt i ett ledigt hörn och gardiner vid fönstren i vardagsrum, sovrum och kontor. Sakerna märks `auto` och läggs om nästa gång man trycker; egna saker rörs inte. **Ta bort småsakerna** tar bort dem.
- Provat på Drömhuset: 12 saker på plan 1 och 17 på plan 2, inga nya anmärkningar i kontrollen av planlösningen.

## Lampor som kastar skuggor (2026-12-18)
- `NightLights.tsx`: i läget Snygg flyttas fyra skuggkastande punktljus (skuggkarta 512) till de fyra lamporna närmast kameran; deras vanliga ljus släcks så att ljusstyrkan blir densamma. Skuggorna räknas bara om när lamporna byts eller huset ändras (och några bilder efteråt, för 3D-modeller som laddas sent): ungefär 3,4 ms per bild annars, 6,3 ms när de räknas om.
- Varje lampa har ett mjukt ljussken (en varm, rund gradient som vänds mot kameran).
- Mellan och Snabb är som förut, utan skuggor och sken.

## Detaljer i kök och badrum (2026-12-18)
- Diskbänken har en ho med kant och mörkare botten, och en blandare med båge och pip. Spisen har svart glashäll med kokzoner och vred på fronten. Handfatet har en blandare med pip och spak.
- Nya saker: **Kakel bakom bänken** (appens tunnelbanekakel med riktiga fogar, `tex:`-delar ritas som en platta med materialet), **Köksfläkt**, skärbräda, vattenkokare, handduk på krok, badrumsmatta, toalettpappershållare och tvålpump med mugg.
- Inred rummen: kakel bakom bänkar som står mot en vägg (bara upp till fönsterbänken där ett fönster sitter), fläkt ovanför en spis mot väggen, en sak per bänk, tvålpump på handfatet, handduk bredvid handfat och dusch/badkar, pappershållare vid wc:n och matta framför duschen/badkaret.
- Provat i Drömhuset utan att spara: inga nya anmärkningar i kontrollen av planlösningen.

## Speglingar i golvet (2026-12-18)
- `FloorReflection.tsx` (läget Snygg): i rummet kameran står i läggs en spegelyta (three `Reflector`, 512 punkter, mipmaps för suddighet) 12 mm över våningens nivå, i rummets form. Den blandas in i golvet med en egen shader: mer spegelbild ju snettare man tittar (Fresnel).
- Glans efter golvmaterial: klinker och schackrutigt 0,5 (skarpast), betong/sten 0,4, trä 0,3 (suddigast), heltäckningsmatta ingen spegling.
- Bara när kameran är inne i ett rum; ute och i Mellan/Snabb finns ingen spegelyta. Kostar ungefär 3–4 ms extra per bild. Fotoläget döljer den (`userData.ptHide`) och räknar fram speglingar själv.

## Markera flera saker (2026-12-21)
- **Markera:** Shift-klick på en vägg, möbel, trappa, zongräns, uppfart eller grund lägger till den eller tar bort den
  ur markeringen. Shift-klick i ett rum tar med väggarna runt rummet och det som står i det. Shift-dra en ruta markerar
  allt som ligger helt inne i rutan, och Ctrl+A markerar allt på våningen. Ett blått streckat ramverk visar markeringen,
  och den syns också i 3D.
- **Ändra allt på en gång:**
  - Dra i något av det markerade (eller inne i ett helt markerat rum) för att flytta allt.
  - Piltangenterna flyttar 1 cm (med Shift 10 cm).
  - Q/E och knapparna vrider 90° kring mitten. Utan väggar går det också i 15°-steg (Shift+Q/E).
  - Spegla vänster–höger eller upp–ner. Dörrarna slår då åt samma håll i det speglade rummet, väggfärgerna byter sida
    och L- och U-trappor svänger åt andra hållet.
  - Kopiera (Ctrl+C) och klistra in (Ctrl+V). På samma våning hamnar kopian bredvid originalet, på en annan våning på
    samma ställe. Kopian blir markerad så att den kan dras på plats.
  - Delete tar bort allt.
  - Allt blir ett enda ångra-steg.
- **Det som följer med:** dörrar och fönster följer sina väggar. Rumsnamn, zongränser och egna elpunkter följer med när
  alla väggar runt rummet är markerade. Väggar som sitter ihop med det markerade töjs med, som när man drar i ett hörn.
- **Kod:** rena funktioner i `src/model/multisel.ts` (markera, flytta/vrida/spegla, ta bort, kopiera, klistra in),
  åtgärderna i `src/editor/multiActions.ts`, panelen `MultiProps` i `src/ui/PropertiesPanel.tsx`. Markeringen är
  `{ kind: 'multi', items }` i `store.ts`, kopian `clipMulti`.
- **Provat i Drömhuset:** hela plan 1 speglad och vriden 90° gav exakt samma rum och ytor. WC:n flyttad 60 cm med väggar
  och möbler, och WC + tvätt + hall kopierade till plan 2.
- **Begränsningar:** väggar vrids bara i steg om 90°, eftersom rumsberäkningen blir fel för sneda hus. En kopia som
  klistras in ovanpå andra väggar delar rummen där; den behöver dras till en fri plats. Speglingen gäller en våning i
  taget.

## Måttband i 2D och 3D (2026-12-21)
- **Verktyget Mät (A)** under Rita: klicka på två punkter för att mäta. Måttet ritas som en orange linje med
  ändstreck och längden i mitten (under 10 m i mm, annars i meter), och ligger kvar tills man tar bort det.
- **Fästpunkter:** väggarnas färdiga ytor och hörn, smygen i dörr- och fönsteröppningar, och möblernas och trappornas
  kanter och hörn. Den andra punkten fäster gärna vinkelrätt mot en yta, så att man får kortaste avståndet. Shift =
  vågrätt eller lodrätt (fäster där linjen möter en kant), Alt = fritt.
- **Ändra:** klicka på ett mått för att markera det och dra i ändarna. Delete tar bort det. Panelen visar längden och,
  för sneda mått, den vågräta och lodräta delen. Med verktyget valt listar panelen alla mått på våningen, med en
  knapp som tar bort alla.
- **Sparas** i våningen (`floor.measures`), följer med i ångra och sparas med huset.
- **3D: knappen 📏 Mät** i 3D-vyn. Klicka på två ställen på väggar, golv, möbler eller marken. Längden visas vid
  linjen, och när punkterna ligger på olika höjd även höjdskillnaden och längden längs golvet. Måtten i 3D sparas inte;
  de rensas med "Rensa mått" eller när Mät stängs av. Klicken markerar inte väggar medan man mäter, och kameran går
  att snurra som vanligt.
- **Kod:** `src/model/measure.ts` (fästpunkter, lägga till, ändra, ta bort), `MeasureSymbol` i
  `src/editor/PlanEditor.tsx`, `MeasureProps` och `MeasureList` i `src/ui/PropertiesPanel.tsx`,
  `src/view3d/Measure3D.tsx`.
- **Provat i Drömhuset:** vardagsrummet mellan väggytorna 9 803 mm, soffan till ytterväggen 1 960 mm, och i 3D över
  golvet och från trappan.

## Anteckningar på ritningen (2026-12-21)
- **Verktyget Lapp (N)** under Rita: klicka där lappen ska sitta och skriv texten i panelen (Enter sätter upp den,
  Shift+Enter ger ny rad). Lappen ritas som en gul nål med nummer och textens början bredvid.
- **Svara och bocka av:** klicka på en lapp (med Markera eller Lapp) för att läsa den, ändra texten, skriva svar och
  bocka av den. Avbockade lappar blir gröna med ✓. Lappen dras för att flyttas, Delete tar bort den.
- **Namn:** var och en skriver in sitt namn en gång (sparas i webbläsaren), så syns vem som skrev lappen och svaren
  och när.
- **Listan:** med verktyget Lapp valt listar panelen alla lappar i huset, våning för våning; klick byter våning och
  visar lappen. Avbockade kan visas. Knappen Lapp har en siffra med antalet lappar som inte är avbockade.
- **3D:** lapparna hänger i brösthöjd på sin plats. Klick visar lappen i panelen. Bocken "Visa lapparna i ritningen
  och i 3D" döljer dem.
- **Sparas** i våningen (`floor.notes`) och med huset på servern. De kommer inte med på utskrivna ritningar. Flyttas
  hela våningen med Markera flera följer lapparna inte med (de står kvar).

## Underlägg: rita ovanpå en bild (2026-12-21)
- **Våning → Underlägg → Lägg in en bild:** en JPG- eller PNG-bild (inskannad ritning, foto av en planritning,
  nybyggnadskartan) läggs mitt i det man ser. Den förminskas till högst 2 400 bildpunkter och sparas som JPEG i
  våningen (`floor.underlay`), så den följer med huset till servern. En våning har en bild.
- **Ange skala:** klicka i båda ändar av ett mått man känner på bilden (Shift = rak linje) och skriv längden
  (12,5 m, 12500 eller 1250 cm). Bilden förstoras eller förminskas kring den första punkten.
- **Flytta bilden:** knappen Flytta bilden, dra sedan i ritningen. Esc eller Klar avslutar.
- **Vridning** (±45° med reglaget, 90° med knappar, Rak), **synlighet** 10–100 %, Visa bilden, Byt bild och Ta bort.
- **Ovanpå ritningen:** har våningen redan väggar läggs bilden ovanpå och blandas (multiplicera) så att vitt blir
  genomskinligt och linjerna syns över rummen. På en tom våning ligger den under allt.
- Bilden syns bara i 2D-ritningen, inte i 3D eller på utskrivna ritningar. Reglagen blir ett ångra-steg per dragning.
- Autosparningen i webbläsaren tål nu att utrymmet tar slut (huset sparas ändå på servern och i fil).
- **PDF (samma dag):** paketet pdfjs-dist läser en PDF-sida och gör den till en bild (2 400 bildpunkter på längden).
  pdf.js laddas först när någon väljer en PDF, så appen blir inte tyngre annars. Sidans bredd på papperet sparas
  (`underlay.paperW`), så skalan kan skrivas som **1:100** i stället för att mäta (gäller en PDF i originalstorlek).
  Har PDF:en flera sidor bläddrar man med ◀ ▶ och skalan behålls. Efter omladdning måste filen väljas igen för att bläddra.

## Spegelvänd hela huset (2026-12-21)
- **Hus-fliken → Spegelvänd hela huset:** ⇆ Vänster–höger eller ⇅ Upp–ner, kring husets mitt (alla våningars väggar),
  så att våningarna fortsätter passa ihop. Ett ångra-steg. `src/model/mirrorHouse.ts`.
- Speglas: väggar (sidornas färger byter plats), dörrar och fönster (slår åt samma håll i det speglade rummet), rum,
  möbler, trappor (svänger åt andra hållet), zongränser, all el (även ute), grunder, uppfart och tomtytor, mått,
  anteckningar, underlägg (bilden vänds), tekniken, gå-lägets start, uteplatsen och sektionslinjerna.
- **Taket:** egna nockriktningar följer med. Pulpettakets höga sida och nockar som flyttats i sidled provas åt båda
  hållen, och det som ger samma tak som före speglingen behålls (jämförs med takhöjden i 81 punkter).
- Ligger kvar: tomtgränsen och prickmarken, norr och markens lutning – de är verkligheten.
- Möbler vrids men spegelvänds inte (en hörnsoffa blir inte en hörnsoffa åt andra hållet).

## Text och pilar på ritningen (2026-12-22)
- **Verktyget Text (X):** klicka där texten ska stå, eller dra från det pilen ska peka på till där texten ska stå för en
  text med pil. Texten skrivs i panelen och syns i ritningen medan man skriver (Enter sätter in, Shift+Enter ny rad).
  Sparas i `floor.texts` (`PlanText`: at, text, size, arrow), logik i `src/model/planText.ts`.
- Tre storlekar: 2,5, 3,5 och 5 mm på papperet. I ritverktyget ritas texten i ritningens mått som en utskrift i 1:100.
- Markera-verktyget: klicka på en text för att ändra den, dra för att flytta (pilspetsen ligger kvar), dra i pilspetsen
  för att peka på något annat. Lägg till eller ta bort pilen i panelen. Delete tar bort. En tömd text tas bort.
- **Utskrift:** texter med pilar och måttbandets kvarliggande mått (måttlinje med snedstreck och längden i mm, vriden
  längs linjen) kommer med på planritningarna i PDF och DXF.
- Spegelvänd hela huset tar med texterna och pilarna.

## Fönster- och dörrförteckning (2026-12-22)
- **Ritningar… → Fönster och dörrar:** ett blad med alla fönster (F1 …), dörrar (D1 …) och garageportar (P1 …):
  beteckning, antal, typ, bredd, höjd, bröstning, utförande och i vilka rum de sitter, med summa per grupp och fönsteryta.
  Lång lista delas på flera blad. Kryssrutan "Fönster- och dörrförteckning" stänger av bladet och beteckningarna.
- Likadana får samma beteckning. Räknas fram i `src/model/openinglist.ts` och sparas inte, så numren kan ändras när
  huset ändras. Tabellen ritas i `src/drawing/openingtable.ts`. Öppningar utan dörr är inte med.
- **Hängning:** högerhängd = gångjärnen till höger när man står på sidan dörren öppnas mot. Höger- och vänsterhängda
  får olika beteckning. Ytterdörrar har också inåt eller utåt.
- **Planritningen (PDF och DXF):** beteckningen i en liten ruta vid varje öppning – utanför ytterväggen innanför
  måttkedjan, och för innerdörrar på sidan dörren inte slår upp mot.
- Måtten är de ritade och räknas som karmens yttermått. Fönstrens öppningssätt och glas finns inte i modellen.

## Areor enligt SS 21054 (2026-12-22)
- **BOA, BIA, BTA och OPA per våning och totalt, och BYA:** på fliken Hus (Areor), som ett eget blad under Ritningar…
  (kryssrutan "Areor") och som en rad i planritningarnas namnruta. Räknas i `src/model/areas.ts`, tabellen ritas i
  `src/drawing/areatable.ts`. Rummens polygoner med valfritt avstånd till väggarna: `roomPolygons` i `rooms.ts`.
- **Källor:** huvudreglerna så som SIS broschyr (2009 års utgåva) och Skatteverkets sida (hänvisar till 2020 års utgåva)
  beskriver dem. Själva standarden (SIS, säljs) är inte läst.
- **BOA och BIA:** insidan av ytterväggarna, med innerväggar (högst 15 cm från varje sida) och trappor på varje plan.
  Biarea: garage, teknikrum (som pannrum), uterum, förråd som bara nås utifrån, källare. I suterräng är det som ligger inom
  6 m från en yttervägg i nivå med eller över marken boarea. Rummets panel har "Räknas som" för eget val (`tag.areaAs`).
- **Snedtak (vindsvåning):** golvet där takhöjden är minst 1,90 m och 60 cm till. Takkupor räknas med.
- **BTA:** till ytterväggarnas utsida; på en vindsvåning samma gräns under snedtaket. **OPA:** rum med öppna sidor
  eller räcke mot ute. **Luftrum** räknas inte, men trappan i det gör det.
- **Förenklat:** ytan under en utskjutande övervåning blir OPA bara om den är ritad som rum med öppna sidor. BYA tar inte
  med takutsprång. Kravet på 60 cm bredd med full höjd och schakt tjockare än 30 cm hanteras inte särskilt.

## Rumsbeskrivning (2026-12-22)
- **Ritningar… → Rumsbeskrivning:** en tabell med ett rum per rad: nummer, namn, area, takhöjd, golv, väggar, tak, el, värme
  och luft, fast inredning och teknik, beteckningarna på fönster och dörrar, och övrigt. Delas på flera blad om den är lång.
  Kryssrutan "Rumsbeskrivning" stänger av bladen och rumsnumren.
- **Rumsnummer:** 101 … på entréplanet, 201 … på plan 2, 001 … i källaren. Står på planritningarna i PDF:en (inte i DXF).
  De räknas uppifrån och ner i ritningen och kan ändras när huset ändras.
- Räknas fram i `src/model/roomdesc.ts` ur rummens material, elpunkterna, `roomFlows` (från- och tilluft, utbruten ur
  `ventilation.ts`), tekniken och möblerna. Tabellen ritas i `src/drawing/roomtable.ts`.
- **I rummets panel:** egna texter för Tak och Övrigt (`tag.ceilingText`, `tag.descText`), och en lista med det som kommer med
  av sig självt. "(förslag)" = appens standard, "Ej valt" = inget är bestämt.

## Mallar att börja från (2026-12-22)
- **Nytt…** öppnar en dialog (`src/ui/NewHouseDialog.tsx`) med tre mallar och Tomt papper. Varje mall visas med små
  planritningar, boarea, hur mycket av tomten huset tar och antal sovrum. Kryssrutan "Med möbler i mallen" kan stängas av.
- **Mallarna** byggs i `src/model/templates.ts` med korta hjälpfunktioner (väggar, dörrar, fönster, trappa, möbler), så att de
  följer appens standardmått: 1-plan (15,3 × 8,9 m, 122 m² boarea), 1½-plan (11,8 × 8,3 m, vindsvåning med takkupa) och
  2-plan (10,5 × 8,7 m). Planlösningarna är egna och ger inga varningar i Kontroll av planlösningen.
- Huset som skapas är inte kopplat till servern, så att det gamla huset inte skrivs över. Ångra tar tillbaka det gamla.
- **Rättat samtidigt:** Inred rummen ställer inte längre saker i trappor och trapphål. Elvarningen om uttag nära dusch gäller
  bara uttag i samma rum. Bjälklagets längsta spann räknar med stödet även för den yttersta bjälken (Drömhuset: 9,70 → 7,35 m).

## Läslänk (2026-12-23)
- **Dela…** i verktygsraden (`src/ui/ShareDialog.tsx`) skapar en länk till huset som är sparat på servern: `/visa/<nyckel>`.
  En länk per hus, den visar alltid den senast sparade versionen. "Stäng av länken" gör den ogiltig för alla.
- **Besökssidan** (`src/ui/ViewerApp.tsx`): huset i 3D med Hela huset / varje våning uppifrån, dag/kväll, bildkvalitet och Gå runt.
  Inget går att ändra, och webbläsarens eget sparade hus rörs inte (`src/viewer.ts`).
- **Servern:** nycklarna (128 bitar) ligger i `data/delningar.json`. `publicHouse` väljer ut det som visas. Budget, lån, priser,
  checklista, tidslinje, lappar, texter, mått, underlägg, tomtens namn och rummens namn skickas aldrig med.
- **Egen port 3004** (`VISA_PORT`) svarar bara på läslänkar, bilder och appens filer. Huvudporten 3002 har inget lösenord och får
  aldrig släppas ut på internet. 3004 är bunden till den egna datorn tills den släpps ut, t.ex. med Tailscale Funnel. Adressen
  utifrån skrivs i `.env` som `HUSBYGGARE_VISA_URL`. Saknas den pekar länken på 3002 och når bara hemma/Tailscale.
  Beslut 2026-12-23: 3004 släpps inte ut, länkarna används bara hemma.
- **Samtidigt:** servern skickar koden packad (gzip), och i gå-läget kan man gå och titta runt med var sitt finger.

## Takfönster (2026-12-23)
- **Verktyget:** Fönster → Takfönster. Klicka i ritningen på våningen närmast under taket, dra för att flytta. Storlek, öppning
  (vridhängt, topphängt, fast) och egna mått i panelen (`src/ui/RoofWindowSection.tsx`). Finns också på fliken Tak.
- **Modellen** (`src/model/roofwindow.ts`): `floor.roofWindows` sparar bara mittpunkt, bredd och längd uppför takfallet. Lutning,
  höjd och ljusschakt räknas ur taket, så fönstret följer med när taket ändras. `model.polys` är orörd, hålen skärs bara i 3D
  (`cutRoofPolys`, `cutCeiling`). Takytor jämförs på läge, inte på objekt, för `roofModel` ger nya objekt varje gång.
- **Går det inte att bygga** (kant, nock, takkupa, vägg under, skorsten, annat takfönster, inget rum) blir det rött i 2D, panelen
  säger varför, och det är inte med i 3D, ritningar eller mängder.
- **Takstolarna:** `rafterFit` i `roofLayer.ts` säger om fönstret skär av någon. "Placera mellan" flyttar det till närmaste lediga
  plats. Annars kapas delarna och växlas av (45×195), med en varning om att konstruktören dimensionerar. Valmens korta sparrar
  ritas inte ut, så där säger appen att den inte vet.
- **Kommer med i:** planritning (streckat), fasader, sektioner, situationsplan, förteckningen (T1 …), rumsbeskrivning, dagsljus,
  soltimmar, energi, material och kostnad (schablon 8 000 + 6 000 kr per fönster), jämförelsen, spegling och läslänken.

## Solceller (2026-12-23)
- **Verktyget:** fliken Tak → Lägg till solceller (`src/ui/SolarSection.tsx`). Panelen listar takfallen med väderstreck, lutning och
  kWh per kW. "Fyll takfallet" lägger så många paneler som får plats, stående eller liggande. Dra i ritningen för att flytta gruppen,
  klicka på en panel i den markerade gruppen för att ta bort den eller lägga tillbaka den.
- **Modellen** (`src/model/solar.ts`): `house.solar.fields` sparar fästpanelens läge, antal kolumner och rader, liggande och
  borttagna paneler. Resten räknas ur taket. Paneler som krockar med kanten (200 mm fritt), nocken, takkupor, skorstenar eller
  takfönster utelämnas. På tak under 5° ställs de upp 10° mot söder med luft mellan raderna.
- **Elproduktionen:** varje halvtimme mitt i varje månad, med solens höjd för orten, direkt och diffust ljus (Hay-Davies) och
  skuggor från `sunScene` och skorstenarna. Instrålningen är NASA POWER:s medelvärden per månad för sju orter (samma klimatorter som i energin).
  Förluster 20 % (`PERFORMANCE`). Kontroll: Stockholm 40° söder 1 023 kWh/kW, öster/väster 30° 759, norr 30° 505. Snö, grannhus och skog
  utanför tomten räknas inte.
- **Pengarna:** 4 400 kr per panel (450 W) + 46 000 kr för växelriktare och el, schablon före avdraget för grön teknik. Budgeten har en
  minuspost: egen användning × elpriset + såld el × 0,50 kr. Andelen man använder själv är en tumregel (`ownUseShare`), och går att ändra.
  60-öringen för såld el finns inte sedan 1 januari 2026. Bankens kalkyl räknar inte med solelen.
- **Kommer med i:** 3D, fasader, sektioner, situationsplan, materiallistan, kalkylen, jämförelsen, råden för tak och el, spegling och läslänken.

## Balkong (2026-12-23)
- **Verktyget:** Balkong (B) i verktygsraden. Klicka vid en yttervägg på övervåningen. Dra för att flytta längs huset, dra i handtagen
  för bredd och djup. Panelen (`src/ui/BalconySection.tsx`) har mått, bärning (stolpar eller utkragad), räcke (spjälor eller glas)
  och en knapp som sätter in en dörr ut, eller byter fönstret mot en dörr om väggen är full.
- **Modellen** (`src/model/balcony.ts`): `floor.balconies` sparar vägg, läge längs väggen, bredd och djup, som en öppning. Den följer med
  när väggen flyttas, delas, slås ihop eller speglas, och försvinner med väggen. Räcket utelämnas där huset står i vägen.
- **Går det inte att bygga** (inte yttervägg, nära marken, taket i vägen, mest inne i huset) blir den röd i 2D och är inte med i resten.
  Varningar: ingen dörr ut, över ett rum (takterrass), utkragad över 1,2 m, djupare än 3 m, stolpe framför dörr eller garageport.
- **Areor:** hela golvet räknas som OPA och i byggnadsarean, och avstånden till tomtgränsen mäts från balkongens kant. Det är försiktigt
  räknat: en utkragad balkong räknas enligt standarden bara om den väsentligt påverkar hur marken under kan användas.
- **Byggdelar** (`src/construction/balcony.ts`): trall, reglar 45×195 var 60:e cm, bärlina, bärbalk, stolpar 115×115 högst 3 m isär, plintar.
  Måtten är schabloner som konstruktören ska räkna på. Priserna är egna uppskattningar.
- **Kommer med i:** 3D, gå-läget (man kan gå ut på den), planritning (streckad med stolpar på våningen under), fasader, sektioner,
  situationsplan, DXF, soltimmar och skugga, material och kostnad, spegling och läslänken. Måttkedjor och snittpilar läggs utanför.

## Rundtur som film (2026-12-23)
- **Knappen:** 🎬 Rundtur i 3D-vyn. Man väljer rum, tempo, liggande eller stående, 1080p eller 720p, rumsnamn i bilden och om filmen ska
  börja med ett varv runt huset. "Titta först" spelar upp den i 3D-vyn, "Gör filmen" ger en MP4 (`src/view3d/TourFilm.tsx`).
- **Vägen** (`src/view3d/tour.ts`): ett rutnät per våning (75 mm) med samma väggar som gå-läget. Möbler kostar mycket att gå igenom.
  I varje rum söks platsen där man ser mest av rummet. I rum under 7 m² får kameran stå i dörröppningen. Ordningen ger kort väg, en
  våning i taget, och trapporna gås steg för steg. Rum utan väg dit nämns i dialogen. Inget sparas i huset.
- **Öppna dörrar:** dörrarna på vägen står öppna i filmen (`openDoors` i `build.ts`), och portar tas bort. Trösklar (`doorSills`) täcker
  springan mellan rummens golv vid alla dörrar och öppningar, även i vanliga 3D-vyn. På övervåningen går de genom bjälklaget.
- **Filen** räknas fram bild för bild (30 per sekund) med webbläsarens VideoEncoder och skrivs av `src/io/mp4.ts`, utan extra paket. Den
  blir jämn även om datorn är långsam. VideoEncoder finns bara på localhost och https. På andra adresser spelas filmen in medan den visas.
- **Fart:** skuggorna räknas bara om när ett ljus flyttas. Uppmätt med Mellan och 720p: 1 min 17 s film på cirka 12 s. Snygg bild går mycket
  långsammare, särskilt när den lokala AI-modellen fyller grafikkortets minne (2–6 bilder per sekund uppmätt med den igång).

## Småfel i 3D och på ritning (2026-12-23)
- **Fläckar och springor i taket:** en innervägg på övervåningen som bara delvis stod på en vägg under, eller stod precis intill trapphålet,
  fick ingen kant genom bjälklaget på resten. Nu byggs kanten på alla bitar som inte täcks av väggen under (`View3D.tsx`), men aldrig över
  en trappa. Kontrollerat med strålar rakt uppåt i ett rutnät i alla rum i de tre husen och mallarna.
- **Sektionen:** innertakets linje ritas rum för rum och följer snedtaket, så att den slutar vid väggarna.
- **Taklampor** (`NightLights.tsx`): syns nu även på dagen. De pendlar i kök, vardagsrum, sovrum och kontor, med underkanten 1,5 m över golvet
  ovanför ett bord och annars minst 2,05 m. I andra rum sitter en kupa i taket. De döljs med Möbler i Visa och med "Väggar nere".
- **Takhöjd vid en punkt** (`src/model/roomheight.ts`): räknar upp genom luftrum och till snedtaket. Lampor och elritningens takuttag sitter där.
- **Köksfläkt över köksö** (`koksflakto`): finns bland möblerna, och Inred rummen hänger upp den över en spis som inte står mot en vägg.

## Häll med inbyggd fläkt (2026-12-24)
- **Möblerna:** "Häll med inbyggd fläkt" (`hallflakt`, 80 × 60 cm) och "Högskåp med ugn och mikro" (`ugnsskap`), eftersom hällen saknar ugn.
  En vanlig spis kan bytas med en knapp i panelen (`src/ui/HobSection.tsx`). Köksfläkten ovanför tas då bort. Inred rummen hänger ingen
  fläkt över hällen.
- **Fläktens luft** (`hobVent`): kolfilter (standard, luften tillbaka i köket) eller kanal ut genom väggen.
- **Kanalen** (`src/construction/hobduct.ts`): går under golvet till närmaste yttervägg där ingen dörr eller lågt fönster är i vägen, och ut
  genom ett fasadgaller. Den visas i ventilationslagret och finns i material och kostnad. Den räknas fram och sparas inte.
- **Råd och varningar:** ugn saknas, köksfläkt hänger kvar ovanför, eldstad i huset, ersättningsluft, inte till FTX, i plattan före gjutning.
- **El:** hällen får trefasuttag som spisen, ugnen en egen grupp och mikron ett uttag.
- **Mått** från Bosch produktblad PXX895D66E och PVQ890H26E: glas 816 × 527 mm, 223 mm djup ner i skåpet, 7,4 kW, 500–622 m³/h med
  kanal ut. Priserna är uppskattningar.

## Korsande tak och innertakens färg (2026-12-24)
- **Tak som korsar varandra** (`topRoofs` i `src/model/roof.ts`): takfallen i `model.polys` är hela och går in under varandra i en vinkel. I 3D,
  innertaken, sektionerna och där väggar möter taket används nu bara den del som ligger överst. Tidigare stack takfoten in i rummet, och
  innertaket följde den lägsta ytan. Kontrollerat i ett rutnät på de tre husen, mallarna och L-, T-, U- och korsformade testhus, raka och vridna.
- **Takfot och hängränna** (`rooftrim.ts`): en kant som delvis går in under ett annat tak delas, så att brädan och rännan bara sitter på den
  fria biten. Tidigare kunde den synliga biten sakna både bräda och ränna, som på tvärlängan i Vårt hus.
- **Innertakens färg** (`src/view3d/ceilingMat.ts`): ytor som vetter nedåt fick bara ljus från marken och himmelsbildens undre halva och blev
  gröngrå. Nu behålls ljusets styrka, men färgen är varmvit och ljuset starkare, som när det studsar från golvet. Gäller inte Fotobild, som
  räknar ut studsarna själv.
