# Att göra och idéer

Här samlar vi tankar och idéer som dyker upp, så att ingen behöver minnas dem.
Nya idéer läggs till under **Idéer att ta tag i**. När något är klart bockas det av och
flyttas in i `PLAN.md`.

## Att fixa i 3D (rundtur 2026-12-17)

Saker som såg konstiga ut när Claude gick runt i Drömhuset och Leonies Hus i läget Snygg.

- [x] **Garageporten:** inget fel – linjerna såg sneda ut bara för att bilden togs snett nerifrån. Rakt framifrån är de vågräta.
- [x] **Gräs på entréplattan:** grässtrån växer upp genom betongplattan vid entrén. Gräset ska hålla sig borta från plattor och altaner.
- [x] **Kakel på väggänden:** där tvättstugans vägg slutar mot det stora rummet på plan 1 syns tvättstugans vita kakel som en smal rand.
- [x] **Taket på avstånd:** takpannornas bild upprepar sig i ett tydligt rutmönster när man ser taket på håll.
- [x] **Trappan saknar ledstång och räcke:** det finns inte i appen alls. Vilplanet står dessutom på ett enda tunt ben.
- [x] **Badrummet på plan 2:** golv och väggar är helt släta, utan mönster av klinker eller kakel.
- [x] **Rummen inomhus på dagen:** de ser gråa och platta ut, med lite ljus från fönstren och grått tak.
- [x] **Fönstren på kvällen:** inget fel. På nära håll ser man in i rummet, med taklampan och väggarna. På avstånd ser rummen jämnt ljusa ut, eftersom de flesta saknar möbler och lamporna inte kastar skuggor. Gardiner och lampor som kastar skuggor finns nu (2026-12-18).
- [ ] **Drömhusets entré (tips, inget fel):** den består av två vanliga dörrar bredvid varandra och kan bytas mot en pardörr.

## Idéer att ta tag i

### Möbler
Möbler fäster mot varandra, det finns tvättpelare, hörnskåp och småsaker med knappen Inred rummen (se PLAN.md).
- [x] Inred rummen: kök och badrum (handdukar, saker på bänken) – klart 2026-12-18.
- [ ] Taklampor ur elritningen som pendlar (modellen Taklampa finns), och en köksfläkt över en spis på köksön.
- [ ] Lampan i det höga vardagsrummet hänger i höjd med plan 2:s golv i stället för under det riktiga taket.

### Kamin och skorsten
Klart: braskamin, kakelugn och öppen spis med skorsten genom våningar och tak (se PLAN.md). Inget kvar just nu.

### Tomten runt huset
Uppfart, enkel trädgård och bilar är klara (se PLAN.md). Inget kvar just nu.

### Teknikrummet
Tekniken går att flytta, vrida, låsa och återställa, med varning för trångt, krockar och dörrar som slår upp, och kan stå på en annan våning (se PLAN.md). Inget kvar just nu.

### Fönster
Hela/delade fönster, spröjs och formerna runt, halvcirkel och trekant är klara (se PLAN.md). Inget kvar just nu.

### Trappor
Trappor kan vara raka, L, U eller spiral, och massiva, öppna med vangstycken eller mittbalk, eller svävande. Inga fler
trapptyper på listan just nu.

### 3D-grafik (senare steg)
Första lyftet (ljus, skuggor, himmel) och knappen Fotobild är gjorda (se PLAN.md). Kvar:
- [x] Riktiga 3D-möbler – byggda i koden (steg 7, 2026-12-11). Färdiga modeller (glTF) kan provas senare, se längre ner.

## Nya funktioner för att planera bygget (2026-12-12)
Valda av användaren. Föreslagen ordning: tomten först, sedan budgeten.
- [x] **Tomt och situationsplan:** klart 2026-12-13 (se PLAN.md). Detaljplanens regler (nockhöjd, totalhöjd, takvinkel, våningar, prickmark) klart 2026-12-17. Kvar som idé: grannhus som skymmer solen, prickmark i 3D och fritt ritad prickmark (inte bara remsor längs gränsen), byggnadshöjd enligt PBF:s mätregel.
- [x] **Hela budgeten och månadskostnaden:** klart 2026-12-13 (se PLAN.md). Bankens kvar att leva på-kalkyl klar 2026-12-15, och den kommer med i Skriv ut / PDF.
- [x] **Jämför två varianter:** klart 2026-12-14 (se PLAN.md). Kvar som idé: jämföra fler än två varianter samtidigt, och soltimmar i jämförelsen.
- [x] **Kontroll av planlösningen:** klart 2026-12-14 (se PLAN.md). Trappornas mått och knappen som flyttar möbeln eller vänder dörren ingår sedan 2026-12-15. Kvar som idé: prova också att vrida möbler och flytta flera möbler i taget.
- [x] **Sol och skugga över dagen:** en kort film över hur solen rör sig, och antal soltimmar för uteplatsen och varje rum. Klart 2026-12-12. Grannhus och skog utanför tomten skymmer inte ännu (kan komma med tomten).
- [x] **Höjder på tomten:** klart 2026-12-15 (se PLAN.md). Kvar som idé: mark som lutar åt två håll eller ritas med egna höjdpunkter, stödmurar, och slänter runt husets gavlar (idag räknas marken i ett tvärsnitt).

## Nya funktioner, valda 2026-12-21
- [x] **Måttband i 2D och 3D:** klart 2026-12-21 (se PLAN.md). Kvar som idé: visa de sparade måtten från ritningen
  även i 3D, och fästa mot hörn när man mäter i 3D.
- [x] **Anteckningar på ritningen:** klart 2026-12-21 (se PLAN.md). Kvar som idé: lapparna följer med när man
  flyttar eller speglar hela våningen, och en notis när någon annan har skrivit en ny lapp eller ett svar.

## Fristående program (beslut 2026-12-21: väntar)
- [ ] Göra Husbyggare till ett eget program som fungerar utan servern och webbläsaren. Två vägar har diskuterats:
  **Tauri** (liten .exe som använder Windows inbyggda webbläsardel, nästan all kod återanvänds, ca 2–4 dagar) och
  **Electron** (hela webbläsaren och servern packas ihop, ca 150–200 MB, ett par dagar). En enklare första
  variant är att göra appen installerbar (PWA). Electron finns i baktanken till senare. Att skriva om allt som ett
  "äkta" program (34 000 rader) är inte värt det.

## Förslag efter granskning mot proffsprogram (2026-12-21)
Inte beslutade ännu. Jämfört med proffsprogram för arkitekter (ArchiCAD, Revit), program för villor (Chief
Architect, Home Designer) och enklare planerare (Planner 5D, Floorplanner, HomeByMe, Sweet Home 3D, köksplanerare).
Appen har redan mer än de enklare programmen när det gäller bygget, kalkylen och kontrollerna. Det som saknas är
mest saker som gör det snabbare att rita, och papper till leverantörer och kommunen.

### Rita snabbare (finns i nästan alla program)
- [x] **Markera flera saker:** klart 2026-12-21 (se PLAN.md).
- [x] **Rita ovanpå en bild:** klart 2026-12-21 för JPG, PNG och PDF (se PLAN.md). Idé: komma ihåg PDF:en efter
  omladdning så att man kan bläddra sidor utan att välja filen igen.
- [x] **Spegelvänd huset:** klart 2026-12-21 (se PLAN.md), Hus-fliken → Spegelvänd hela huset. Idé: möbler som inte är
  symmetriska (hörnsoffa, L-kök) vrids men blir inte spegelvända – en spegelvänd variant av dem.
- [x] **Kopiera en våning eller ett rum** med väggar, dörrar, fönster och möbler: klart 2026-12-21 med flermarkeringen
  (Ctrl+A eller Shift-klick i rummen, Ctrl+C, byt våning, Ctrl+V).
- [x] **Text och pilar på ritningen**, och egna måttlinjer: klart 2026-12-22 (se PLAN.md). Måttbandets mått är de egna
  måttlinjerna och kommer nu med på utskrifterna. Idé: texter, mått och lappar följer med när man markerar och flyttar
  hela våningen (Ctrl+A).
- [x] **Börja från en mall:** klart 2026-12-22 (se PLAN.md), 1-plan, 1½-plan och 2-plan under Nytt… Idéer: fler mallar (hus med
  garage, vinkelhus, suterräng, attefallshus) och att spara ett eget hus som mall.

### Papper till leverantörer och kommunen
- [x] **Areor enligt svensk standard (SS 21054):** klart 2026-12-22 (se PLAN.md). Idéer: räkna ytan under en utskjutande
  övervåning som öppenarea, och takutsprång i byggnadsarean.
- [x] **Fönster- och dörrförteckning:** klart 2026-12-22 (se PLAN.md). Idéer: välja hur fönstren öppnas (fast, sidohängt,
  vridfönster) och glastyp per fönster, en liten bild av varje fönster i listan, och listan som Excel-fil.
- [x] **Rumsbeskrivning:** klart 2026-12-22 (se PLAN.md). Idéer: golvlister, dörrfoder och takmaterial som egna val, listan
  som Excel-fil, och rumsnumren också i DXF.
- [x] **Läslänk:** klart 2026-12-23 (se PLAN.md). Idéer: planritningen i besöksläget, välja rum att hoppa till, lämna en
  kommentar via länken, och en länk som slutar gälla efter en viss tid.

### Mer hus
- [x] **Takfönster:** klart 2026-12-23 (se PLAN.md). Idéer: gardin eller markis i takfönstret, öppet fönster i 3D, flera fönster
  tätt ihop i en rad, och att takfönster, texter och mått följer med när man markerar allt och flyttar.
- [ ] Småfel i 3D och på ritning (fanns före takfönstren): en liten ljus prick i taket vid gaveln på 1½-plansmallen, och
  innertakets linje i sektionen går ut förbi väggarna på hus med vindsvåning. En liten mörk fläck i taket under en dörr på
  övervåningen (2-plansmallen, över köket).
- [ ] **Fler taktyper:** brutet tak (mansardtak) och tak i två plan (tvåplanstak).
- [x] **Solceller på taket** (2026-12-23): fyll ett takfall, flytta gruppen, ta bort enskilda paneler. Årsproduktion efter riktning,
  lutning och skugga, med i kalkylen, månadskostnaden, 3D och ritningarna. Se PLAN.md.
- [ ] Solceller, idéer: batteri, andra panelstorlekar, svarta takpannor med solceller, solel i energiberäkningen (primärenergitalet),
  paneler på en plats i trädgården, och jämföra instrålningen med PVGIS när tjänsten är öppen igen (stängd till 4 januari 2027).
- [x] **Balkong på övervåningen** (2026-12-23): sitter fast i ytterväggen, med stolpar eller utkragad, räcke av spjälor eller glas. Se PLAN.md.
- [ ] Balkong, idéer: takterrass med tätskikt över ett rum, trappa ner till marken, tak eller markis över balkongen, runda eller
  L-formade balkonger, möbler på balkongen, och att den följer med när man kopierar väggar.

### Visa och skicka
- [x] **Spara en rundtur som film** (2026-12-23): 🎬 Rundtur i 3D-vyn, kameran går själv genom rummen man väljer. Se PLAN.md.
- [ ] Rundtur, idéer: 360-bild som går att titta runt i på mobilen, rundturen i läslänken, välja ordningen på rummen själv, musik,
  ut på balkong och uteplats, och dörrar som öppnas när man kommer.
- [ ] **Byta filer med arkitekt och konstruktör:** läsa in DWG/DXF, och spara IFC (formatet som proffsprogrammen
  läser).
- [ ] **Kontrollera att appen fungerar på surfplatta och mobil** med fingrarna (nypa för att zooma, dra för att flytta).

## Bättre grafik – plan i steg (2026-12-10)
Ett steg i taget, det som syns mest först. Varje steg ska fungera i både ✨ Snygg och ⚡ Snabb bild och i 📷 Fotobild.
- [x] **Steg 1 – Städa bort fel som syns:** klart 2026-12-10 (se PLAN.md). Fönster intill en låg knävägg rättat 2026-12-12.
  Ursprunglig beskrivning: delar som flimrar eller sticker igenom varandra (väggtoppar och gavelfönster genom ett lågt tak, takstolar av stål genom taket, små glipor och vita fläckar i hörn). Gå igenom några hus från olika vinklar och rätta allt som ser trasigt ut.
- [x] **Steg 2 – Taket på riktigt:** klart 2026-12-11 (se PLAN.md). Plåt i ränndalar och runt takkupor klart 2026-12-12. Takstolar kortas vid takkupor 2026-12-12. Takets tjocklek syns via brädorna.
  Ursprunglig beskrivning: takets tjocklek i kanten, takfotsbräda och vindskivor, nockpannor längs nocken, hängrännor och stuprör, plåt runt skorsten och takkupor.
- [x] **Steg 3 – Fasaden:** klart 2026-12-11 (se PLAN.md). Väggen ovanför uterummets tak rättad 2026-12-12. Fönster och ytterdörrar sitter långt ut i väggen med nisch på insidan sedan 2026-12-12.
  Ursprunglig beskrivning: fönster och dörrar med karm, båge och djup (sitter en bit in i väggen, med smyg och fönsterbleck), foder, sockel där grunden syns, knutbrädor i hörnen, ytterbelysning vid entrén.
- [x] **Steg 4 (klart 2026-12-11, se PLAN.md; stjärnor klart 2026-12-12) – Ljus och himmel:** solen efter husets läge mot norr, med val av tid på dygnet och årstid (bra för att se var solen ligger på tomten), mjukare och mer naturlig himmel, kvällsläge där lamporna inne lyser.
- [x] **Steg 5 (klart 2026-12-11, se PLAN.md; staket och lutande mark klart 2026-12-12; kvar: grund och ritningar räknar med plan mark, ingen suterräng) – Tomten:** gräs som ser ut som gräs, grus och plattor på uppfart och gångar, bättre träd och buskar, staket och häck, en horisont i stället för en kant.
- [x] **Steg 6 (klart 2026-12-11, se PLAN.md; glasets spegling och golvlisterna klart 2026-12-12) – Inomhus:** golvlister och taklister, lampor som ger ljus, dagsljus genom fönstren, glas och speglar som speglar.
- [x] **Steg 7 – Riktiga 3D-möbler:** klart 2026-12-11 med möbler byggda i koden (sätt 1, se PLAN.md). Kontorsstol, braskamin, badkar och dusch klart 2026-12-12.
- [x] **Steg 9 – Riktiga material och himmel:** klart 2026-12-17 (se PLAN.md). 16 fotograferade material och 4 himlar från Poly Haven i snygg bild, val mellan sol och mulet.
- [x] **Steg 10 – Omgivning:** klart 2026-12-17 (se PLAN.md). Kvar som idé: träd som rör sig i vinden, blommor i gräset, olika trädarter (björk, tall).
- [x] **Steg 11 – Detaljer på huset:** klart 2026-12-17 (se PLAN.md). Kvar som idé: takpapp med våder och skarvar.
- [x] **Steg 12 – Fotoläge med verkligt ljus:** klart 2026-12-17 (se PLAN.md). Brusfilter (OIDN) och kvällsbilder med lampor klart samma dag.
- [x] **Steg 8 – Fart:** klart 2026-12-11. 3D-bilden ritas bara om när något ändras, nytt läge "Mellan" mellan Snygg och Snabb, skärpan begränsas och möblernas delar slås ihop. Väggar, karmar, dörrar och trappor slås ihop sedan 2026-12-12.

## Kvarvarande faser

### Fas 6 – Resultat
Klar (se PLAN.md).

## Mindre förbättringar som noterats tidigare
- [x] Hus med väggar som är sneda med flit får ett riktigt tak som följer väggarna (2026-12-12, se PLAN.md).
- [x] Färdiga 3D-möbelmodeller: klart 2026-12-17 (se PLAN.md), 13 modeller från Poly Haven. Kvar som idé: moderna sängar, kök och badrum finns inte hos Poly Haven – leta på andra ställen om det behövs, och fråga först.
