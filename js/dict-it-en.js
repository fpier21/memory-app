// Dizionario italiano → inglese per la ricerca nelle foto.
// Il modello delle immagini (SigLIP 2) capisce molto meglio l'inglese: le parole della ricerca
// vengono tradotte qui, una per una, senza modelli né memoria in più.
// Formato: "italiano=english" separati da ";". Si possono aggiungere voci liberamente.
const RAW = `
persona=person;persone=people;gente=people;uomo=man;donna=woman;bambino=child;bambina=little girl;bimbo=child;bimba=little girl;neonato=baby;neonata=baby;
ragazzo=boy;ragazza=girl;ragazzi=teenagers;anziano=elderly man;anziana=elderly woman;nonno=grandfather;nonna=grandmother;famiglia=family;amici=friends;
amico=friend;amica=friend;coppia=couple;sposi=bride and groom;sposa=bride;folla=crowd;gruppo=group of people;selfie=selfie;ritratto=portrait;volto=face;
viso=face;faccia=face;sorriso=smile;occhi=eyes;occhio=eye;mano=hand;mani=hands;piedi=feet;piede=foot;capelli=hair;barba=beard;tatuaggio=tattoo;
corpo=body;braccio=arm;gamba=leg;bocca=mouth;naso=nose;orecchio=ear;dito=finger;
cane=dog;cagnolino=puppy;cucciolo=puppy;gatto=cat;gattino=kitten;micio=cat;cavallo=horse;pony=pony;asino=donkey;mucca=cow;vacca=cow;toro=bull;
vitello=calf;maiale=pig;pecora=sheep;agnello=lamb;capra=goat;gallina=chicken;pollo=chicken;gallo=rooster;anatra=duck;oca=goose;tacchino=turkey;
coniglio=rabbit;criceto=hamster;topo=mouse;ratto=rat;scoiattolo=squirrel;riccio=hedgehog;volpe=fox;lupo=wolf;orso=bear;cervo=deer;capriolo=roe deer;
cinghiale=wild boar;leone=lion;leonessa=lioness;tigre=tiger;leopardo=leopard;ghepardo=cheetah;giraffa=giraffe;zebra=zebra;elefante=elephant;
rinoceronte=rhinoceros;ippopotamo=hippopotamus;scimmia=monkey;gorilla=gorilla;cammello=camel;canguro=kangaroo;koala=koala;panda=panda;
uccello=bird;uccellino=small bird;passero=sparrow;piccione=pigeon;colomba=dove;gabbiano=seagull;aquila=eagle;falco=hawk;gufo=owl;civetta=owl;
pappagallo=parrot;cigno=swan;fenicottero=flamingo;pinguino=penguin;cicogna=stork;airone=heron;corvo=crow;rondine=swallow;pavone=peacock;
pesce=fish;pesci=fish;squalo=shark;delfino=dolphin;balena=whale;foca=seal;tartaruga=turtle;polpo=octopus;medusa=jellyfish;granchio=crab;
aragosta=lobster;gambero=shrimp;gamberi=shrimp;stella marina=starfish;conchiglia=seashell;conchiglie=seashells;rana=frog;serpente=snake;
lucertola=lizard;coccodrillo=crocodile;insetto=insect;farfalla=butterfly;ape=bee;api=bees;vespa=wasp;formica=ant;ragno=spider;ragnatela=spider web;
mosca=fly;zanzara=mosquito;coccinella=ladybug;libellula=dragonfly;lumaca=snail;chiocciola=snail;bruco=caterpillar;scarabeo=beetle;animale=animal;
animali=animals;zoo=zoo;acquario=aquarium;
cibo=food;piatto=dish;pasta=pasta;spaghetti=spaghetti;pizza=pizza;pane=bread;panino=sandwich;tramezzino=sandwich;focaccia=focaccia;grissini=breadsticks;
risotto=risotto;riso=rice;lasagne=lasagna;gnocchi=gnocchi;ravioli=ravioli;tortellini=tortellini;zuppa=soup;minestra=soup;brodo=broth;insalata=salad;
carne=meat;bistecca=steak;salsiccia=sausage;salame=salami;prosciutto=ham;pancetta=bacon;hamburger=hamburger;polpette=meatballs;arrosto=roast;
pesce fritto=fried fish;frittura=fried food;sushi=sushi;uovo=egg;uova=eggs;frittata=omelette;formaggio=cheese;mozzarella=mozzarella;parmigiano=parmesan cheese;
burro=butter;latte=milk;yogurt=yogurt;gelato=ice cream;torta=cake;dolce=dessert;dolci=sweets;biscotti=cookies;biscotto=cookie;cioccolato=chocolate;
cornetto=croissant;brioche=croissant;crostata=tart;tiramisù=tiramisu;tiramisu=tiramisu;caramelle=candy;miele=honey;marmellata=jam;
frutta=fruit;mela=apple;mele=apples;pera=pear;banana=banana;arancia=orange;arance=oranges;limone=lemon;limoni=lemons;mandarino=tangerine;
fragola=strawberry;fragole=strawberries;ciliegie=cherries;ciliegia=cherry;uva=grapes;pesca=peach;albicocca=apricot;prugna=plum;fico=fig;fichi=figs;
anguria=watermelon;cocomero=watermelon;melone=melon;ananas=pineapple;kiwi=kiwi;mango=mango;cocco=coconut;lamponi=raspberries;mirtilli=blueberries;
melagrana=pomegranate;noci=walnuts;nocciole=hazelnuts;mandorle=almonds;castagne=chestnuts;
verdura=vegetables;verdure=vegetables;pomodoro=tomato;pomodori=tomatoes;patata=potato;patate=potatoes;patatine=french fries;carota=carrot;carote=carrots;
zucchina=zucchini;zucchine=zucchini;melanzana=eggplant;melanzane=eggplants;peperone=bell pepper;peperoni=bell peppers;peperoncino=chili pepper;
cipolla=onion;cipolle=onions;aglio=garlic;lattuga=lettuce;spinaci=spinach;cavolo=cabbage;broccoli=broccoli;cavolfiore=cauliflower;carciofo=artichoke;
carciofi=artichokes;asparagi=asparagus;funghi=mushrooms;fungo=mushroom;zucca=pumpkin;fagioli=beans;piselli=peas;ceci=chickpeas;lenticchie=lentils;
mais=corn;olive=olives;oliva=olive;basilico=basil;rosmarino=rosemary;erbe=herbs;spezie=spices;sale=salt;pepe=pepper;olio=oil;aceto=vinegar;
zucchero=sugar;farina=flour;capperi=capers;
bevanda=drink;acqua=water;caffè=coffee;caffe=coffee;cappuccino=cappuccino;tè=tea;te=tea;tisana=herbal tea;succo=juice;spremuta=orange juice;
vino=wine;vino rosso=red wine;vino bianco=white wine;birra=beer;spumante=sparkling wine;champagne=champagne;cocktail=cocktail;aperitivo=aperitif;
spritz=spritz cocktail;negroni=negroni cocktail;bottiglia=bottle;bicchiere=glass;bicchieri=glasses;tazza=cup;tazzina=espresso cup;caraffa=jug;
lattina=can;cannuccia=straw;
colazione=breakfast;pranzo=lunch;cena=dinner;merenda=snack;ristorante=restaurant;trattoria=trattoria restaurant;pizzeria=pizzeria;bar=bar;
pasticceria=pastry shop;panetteria=bakery;forno=oven;mercato=market;supermercato=supermarket;spesa=groceries;cucina=kitchen;tavola=table;
tavolo=table;apparecchiata=set table;menu=menu;menù=menu;ricetta=recipe;picnic=picnic;barbecue=barbecue;grigliata=barbecue;festa=party;
compleanno=birthday;candeline=birthday candles;regalo=gift;regali=gifts;pacco=package;
mare=sea;spiaggia=beach;sabbia=sand;onda=wave;onde=waves;costa=coast;scogliera=cliff;scogli=rocks;scoglio=rock;baia=bay;golfo=gulf;
isola=island;isole=islands;porto=harbor;molo=pier;faro=lighthouse;oceano=ocean;laguna=lagoon;lago=lake;fiume=river;torrente=stream;
ruscello=creek;cascata=waterfall;cascate=waterfalls;sorgente=spring;palude=swamp;piscina=swimming pool;
montagna=mountain;montagne=mountains;monte=mountain;vetta=summit;cima=summit;collina=hill;colline=hills;valle=valley;vallata=valley;
ghiacciaio=glacier;vulcano=volcano;grotta=cave;roccia=rock;rocce=rocks;sasso=stone;sassi=stones;pietra=stone;canyon=canyon;deserto=desert;
duna=dune;dune=dunes;bosco=woods;foresta=forest;giungla=jungle;prato=meadow;prati=meadows;campo=field;campi=fields;campagna=countryside;
vigneto=vineyard;vigna=vineyard;vigneti=vineyards;uliveto=olive grove;frutteto=orchard;orto=vegetable garden;giardino=garden;parco=park;
sentiero=trail;radura=clearing;paesaggio=landscape;panorama=panoramic view;vista=view;orizzonte=horizon;natura=nature;
albero=tree;alberi=trees;pino=pine tree;abete=fir tree;palma=palm tree;palme=palm trees;quercia=oak tree;olivo=olive tree;ulivo=olive tree;
cipresso=cypress tree;cipressi=cypress trees;betulla=birch tree;salice=willow;foglia=leaf;foglie=leaves;ramo=branch;tronco=tree trunk;
radici=roots;fiore=flower;fiori=flowers;rosa=rose;rose=roses;tulipano=tulip;tulipani=tulips;girasole=sunflower;girasoli=sunflowers;
margherita=daisy;margherite=daisies;papavero=poppy;papaveri=poppies;lavanda=lavender;orchidea=orchid;giglio=lily;ciclamino=cyclamen;
glicine=wisteria;bouquet=bouquet;mazzo di fiori=bouquet of flowers;pianta=plant;piante=plants;cactus=cactus;erba=grass;muschio=moss;
felce=fern;siepe=hedge;vaso=vase;fioriera=planter;
cielo=sky;nuvola=cloud;nuvole=clouds;sole=sun;luna=moon;luna piena=full moon;stella=star;stelle=stars;via lattea=milky way;
alba=sunrise;tramonto=sunset;crepuscolo=dusk;arcobaleno=rainbow;pioggia=rain;temporale=thunderstorm;fulmine=lightning;tempesta=storm;
neve=snow;nevicata=snowfall;ghiaccio=ice;nebbia=fog;foschia=mist;vento=wind;sereno=clear sky;nuvoloso=cloudy;caldo=hot weather;
freddo=cold weather;inverno=winter;primavera=spring;estate=summer;autunno=autumn;giorno=day;notte=night;sera=evening;mattina=morning;
mattino=morning;pomeriggio=afternoon;mezzogiorno=noon;buio=darkness;luce=light;ombra=shadow;riflesso=reflection;
città=city;citta=city;paese=village;villaggio=village;borgo=village;centro storico=old town;quartiere=neighborhood;strada=street;
strade=streets;via=street;vicolo=alley;viale=avenue;piazza=square;incrocio=intersection;marciapiede=sidewalk;semaforo=traffic light;
ponte=bridge;tunnel=tunnel;galleria=tunnel;autostrada=highway;rotonda=roundabout;parcheggio=parking lot;stazione=train station;
aeroporto=airport;metropolitana=subway;metro=subway;fermata=bus stop;porto turistico=marina;grattacielo=skyscraper;grattacieli=skyscrapers;
palazzo=building;palazzi=buildings;edificio=building;edifici=buildings;condominio=apartment building;casa=house;case=houses;villa=villa;
cascina=farmhouse;fattoria=farm;baita=mountain hut;rifugio=mountain hut;capanna=hut;tenda=tent;campeggio=campsite;roulotte=caravan;
castello=castle;torre=tower;mura=city walls;chiesa=church;cattedrale=cathedral;duomo=cathedral;basilica=basilica;cappella=chapel;
campanile=bell tower;monastero=monastery;convento=convent;tempio=temple;moschea=mosque;sinagoga=synagogue;cimitero=cemetery;
museo=museum;teatro=theater;cinema=cinema;biblioteca=library;scuola=school;università=university;universita=university;ospedale=hospital;
farmacia=pharmacy;ufficio=office;fabbrica=factory;negozio=shop;negozi=shops;vetrina=shop window;centro commerciale=shopping mall;
hotel=hotel;albergo=hotel;stadio=stadium;palestra=gym;rovine=ruins;rudere=ruins;anfiteatro=amphitheater;colosseo=colosseum;arco=arch;
colonna=column;colonne=columns;fontana=fountain;statua=statue;monumento=monument;obelisco=obelisk;architettura=architecture;
facciata=facade;cupola=dome;tetto=roof;tetti=rooftops;balcone=balcony;terrazza=terrace;finestra=window;finestre=windows;porta=door;
portone=front door;cancello=gate;scala=stairs;scale=stairs;muro=wall;mattoni=bricks;graffiti=graffiti;murales=mural;insegna=sign;
cartello=sign;cartelli=signs;lampione=street lamp;
stanza=room;camera=bedroom;camera da letto=bedroom;soggiorno=living room;salotto=living room;bagno=bathroom;doccia=shower;vasca=bathtub;
lavandino=sink;specchio=mirror;corridoio=hallway;cantina=cellar;soffitta=attic;garage=garage;letto=bed;divano=sofa;poltrona=armchair;
sedia=chair;sedie=chairs;scrivania=desk;armadio=wardrobe;libreria=bookshelf;mensola=shelf;cassetto=drawer;lampada=lamp;lampadario=chandelier;
tappeto=rug;tenda da sole=awning;tende=curtains;cuscino=pillow;coperta=blanket;lenzuola=bed sheets;camino=fireplace;caminetto=fireplace;
termosifone=radiator;frigorifero=refrigerator;frigo=refrigerator;lavatrice=washing machine;lavastoviglie=dishwasher;fornello=stove;
pentola=pot;padella=frying pan;moka=moka pot;forchetta=fork;coltello=knife;cucchiaio=spoon;piatti=plates;tovaglia=tablecloth;
candela=candle;candele=candles;orologio=clock;sveglia=alarm clock;quadro appeso=framed picture;cornice=picture frame;mobili=furniture;
mobile=furniture;trasloco=moving boxes;scatola=box;scatole=boxes;cesto=basket;valigia=suitcase;borsa=bag;zaino=backpack;portafoglio=wallet;
chiavi=keys;chiave=key;ombrello=umbrella;occhiali=glasses;occhiali da sole=sunglasses;gioielli=jewelry;anello=ring;collana=necklace;
orecchini=earrings;braccialetto=bracelet;profumo=perfume;trucco=makeup;
vestito=dress;vestiti=clothes;abito=suit;abiti=clothes;giacca=jacket;giubbotto=jacket;cappotto=coat;piumino=down jacket;maglia=sweater;
maglione=sweater;felpa=sweatshirt;maglietta=t-shirt;camicia=shirt;pantaloni=trousers;jeans=jeans;gonna=skirt;pantaloncini=shorts;
costume=swimsuit;costume da bagno=swimsuit;bikini=bikini;scarpe=shoes;scarpa=shoe;scarponi=boots;stivali=boots;sandali=sandals;
ciabatte=slippers;scarpe da ginnastica=sneakers;cappello=hat;berretto=cap;cuffia=beanie;sciarpa=scarf;guanti=gloves;cravatta=tie;
cintura=belt;calze=socks;pigiama=pajamas;divisa=uniform;moda=fashion;
macchina=car;auto=car;automobile=car;automobili=cars;moto=motorcycle;motocicletta=motorcycle;motorino=scooter;scooter=scooter;vespa piaggio=vespa scooter;
bicicletta=bicycle;bici=bicycle;monopattino=kick scooter;camion=truck;furgone=van;autobus=bus;pullman=coach bus;tram=tram;treno=train;
treni=trains;binari=railway tracks;aereo=airplane;aerei=airplanes;elicottero=helicopter;nave=ship;navi=ships;traghetto=ferry;barca=boat;
barche=boats;barca a vela=sailboat;veliero=sailing ship;gommone=dinghy;canoa=canoe;kayak=kayak;yacht=yacht;taxi=taxi;trattore=tractor;
ambulanza=ambulance;polizia=police;pompieri=firefighters;volante=steering wheel;targa=license plate;ruota=wheel;casco=helmet;
benzina=gas station;distributore=gas station;traffico=traffic;ingorgo=traffic jam;viaggio=travel;vacanza=vacation;vacanze=holiday;
gita=day trip;escursione=hike;passeggiata=walk;
documento=document;documenti=documents;foglio=sheet of paper;fogli=papers;pagina=page;pagine=pages;libro=book;libri=books;
quaderno=notebook;agenda=planner;diario=diary;giornale=newspaper;rivista=magazine;articolo=article;lettera=letter;busta=envelope;
cartolina=postcard;biglietto=ticket;biglietti=tickets;scontrino=receipt;ricevuta=receipt;fattura=invoice;bolletta=utility bill;
contratto=contract;modulo=form;certificato=certificate;passaporto=passport;carta d'identità=id card;carta di identita=id card;
patente=driver license;tessera=card;carta di credito=credit card;bancomat=debit card;soldi=money;banconote=banknotes;monete=coins;
moneta=coin;assegno=check;mappa=map;cartina=map;piantina=floor plan;progetto=blueprint;disegno=drawing;schizzo=sketch;appunti=notes;
nota=note;note=notes;elenco=list;lista=list;calendario=calendar;orario=timetable;tabella=table;grafico=chart;diagramma=diagram;
schema=diagram;formula=formula;equazione=equation;lavagna=blackboard;lavagnetta=whiteboard;post-it=sticky note;scritta=writing;
scrittura=handwriting;scritto a mano=handwriting;scritta a mano=handwriting;calligrafia=handwriting;firma=signature;testo=text;
screenshot=screenshot;schermata=screenshot;etichetta=label;codice a barre=barcode;qr=qr code;codice qr=qr code;volantino=flyer;
manifesto=poster;locandina=poster;poster=poster;menu del ristorante=restaurant menu;
telefono=phone;cellulare=mobile phone;smartphone=smartphone;computer=computer;portatile=laptop;tastiera=keyboard;mouse=computer mouse;
schermo=screen;monitor=monitor;televisore=television;tv=television;tablet=tablet;cuffie=headphones;auricolari=earbuds;fotocamera=camera;
macchina fotografica=camera;stampante=printer;cavo=cable;caricatore=charger;batteria=battery;penna=pen;matita=pencil;forbici=scissors;
righello=ruler;colla=glue;libretto=booklet;
attrezzi=tools;martello=hammer;cacciavite=screwdriver;trapano=drill;chiave inglese=wrench;sega=saw;scala a pioli=ladder;secchio=bucket;
scopa=broom;corda=rope;catena=chain;lucchetto=padlock;vite=screw;chiodo=nail;cassetta=toolbox;
arte=art;quadro=painting;quadri=paintings;dipinto=painting;dipinti=paintings;pittura=painting;tela=canvas;affresco=fresco;affreschi=frescoes;
mosaico=mosaic;scultura=sculpture;sculture=sculptures;mostra=art exhibition;esposizione=exhibition;galleria d'arte=art gallery;
astratto=abstract;astratta=abstract;ritratti=portraits;natura morta=still life;acquerello=watercolor;illustrazione=illustration;
fumetto=comic;fumetti=comics;fotografia=photograph;foto=photo;cartone animato=cartoon;
musica=music;concerto=concert;chitarra=guitar;pianoforte=piano;piano=piano;violino=violin;batteria musicale=drum kit;tamburo=drum;
tromba=trumpet;sassofono=saxophone;microfono=microphone;palco=stage;cantante=singer;band=band;disco=vinyl record;vinile=vinyl record;
spettacolo=show;danza=dance;ballo=dancing;ballerina=ballerina;opera=opera;
sport=sport;calcio=soccer;pallone=ball;palla=ball;partita=match;partita di calcio=soccer match;tennis=tennis;racchetta=racket;
basket=basketball;pallavolo=volleyball;nuoto=swimming;corsa=running;maratona=marathon;ciclismo=cycling;sci=skiing;sciare=skiing;
scialpinismo=ski touring;snowboard=snowboard;surf=surfing;vela=sailing;arrampicata=climbing;trekking=hiking;yoga=yoga;golf=golf;
pesca sportiva=fishing;pescare=fishing;canna da pesca=fishing rod;campo da calcio=soccer field;piste=ski slopes;pista=track;
gioco=game;giochi=games;giocattolo=toy;giocattoli=toys;peluche=teddy bear;orsacchiotto=teddy bear;bambola=doll;carte=playing cards;
scacchi=chess;scacchiera=chessboard;puzzle=puzzle;videogioco=video game;altalena=swing;scivolo=slide;
natale=christmas;albero di natale=christmas tree;presepe=nativity scene;pasqua=easter;carnevale=carnival;capodanno=new year's eve;
fuochi d'artificio=fireworks;fuochi=fireworks;matrimonio=wedding;battesimo=baptism;laurea=graduation;manifestazione=demonstration;
fiera=fair;sagra=food festival;processione=procession;
fuoco=fire;fiamma=flame;falò=bonfire;fumo=smoke;incendio=wildfire;
colore=color;colori=colors;colorato=colorful;colorata=colorful;colorati=colorful;colorate=colorful;rosso=red;rossa=red;rossi=red;rosse=red;
blu=blue;azzurro=light blue;azzurra=light blue;celeste=light blue;verde=green;verdi=green;giallo=yellow;gialla=yellow;gialli=yellow;
arancione=orange;viola=purple;rosa chiaro=pink;fucsia=pink;marrone=brown;nero=black;nera=black;neri=black;nere=black;bianco=white;
bianca=white;bianchi=white;bianche=white;grigio=gray;grigia=gray;oro=gold;dorato=golden;argento=silver;bianco e nero=black and white;
rettangolo=rectangle;rettangoli=rectangles;quadrato=square;quadrati=squares;cerchio=circle;cerchi=circles;triangolo=triangle;
triangoli=triangles;linea=line;linee=lines;righe=stripes;a righe=striped;a quadri=checkered;pois=polka dots;geometrico=geometric;
geometrica=geometric;
grande=big;piccolo=small;piccola=small;vecchio=old;vecchia=old;antico=ancient;antica=ancient;moderno=modern;moderna=modern;
nuovo=new;nuova=new;rotto=broken;rotta=broken;bello=beautiful;bella=beautiful;brutto=ugly;pieno=full;vuoto=empty;alto=tall;
basso=low;lungo=long;corto=short;caldo=warm;bagnato=wet;illuminato=illuminated;illuminata=illuminated;notturno=night;notturna=night;
innevato=snowy;innevata=snowy;innevate=snowy;innevati=snowy;nuvolosa=cloudy;soleggiato=sunny;soleggiata=sunny;
legno=wood;di legno=wooden;metallo=metal;ferro=iron;vetro=glass;plastica=plastic;carta=paper;cartone=cardboard;stoffa=fabric;
tessuto=fabric;lana=wool;pelle=leather;marmo=marble;ceramica=ceramic;porcellana=porcelain;cemento=concrete;
lavoro=work;riunione=meeting;conferenza=conference;presentazione=presentation;lezione=lesson;classe=classroom;aula=classroom;
studio=study;esame=exam;ospedaliero=hospital;medico=doctor;dottore=doctor;infermiera=nurse;medicina=medicine;medicine=medicines;
pillole=pills;cerotto=bandage;dentista=dentist;
`;

const DICT = new Map();
for (const pair of RAW.split(';')) {
  const [it, en] = pair.split('=').map(s => s && s.trim().toLowerCase());
  if (it && en && !DICT.has(it)) DICT.set(it, en);
}

const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const NORM = new Map([...DICT].map(([k, v]) => [norm(k), v]));
const STOP = new Set('il lo la i gli le un uno una un\' l\' di a da in con su per tra fra del dello della dei degli delle al allo alla ai agli alle dal dalla dai nel nello nella nei negli nelle sul sulla sui e o ed che con mia mio miei mie tua tuo sua suo nostro nostra'.split(' '));

// Forme alternative di una parola (plurali e femminili più comuni).
function variants(w) {
  const out = [w];
  const rules = [[/([cg])i$/, '$1io'], [/([cg])e$/, '$1ia'], [/chi$/, 'co'], [/ghi$/, 'go'], [/che$/, 'ca'], [/ghe$/, 'ga'], [/ie$/, 'ia'], [/i$/, 'o'], [/i$/, 'e'], [/e$/, 'a'], [/a$/, 'o'], [/e$/, 'o']];
  for (const [re, rep] of rules) if (re.test(w)) out.push(w.replace(re, rep));
  return out;
}

function lookup(w) {
  for (const v of variants(w)) {
    if (DICT.has(v)) return DICT.get(v);
    const n = norm(v);
    if (NORM.has(n)) return NORM.get(n);
  }
  return null;
}

// Traduce una ricerca per il modello delle foto. Prima le espressioni di più parole
// ("fuochi d'artificio"), poi le singole; le parole sconosciute (nomi propri come
// "mondrian") restano come sono. Restituisce null se non c'era niente da tradurre.
export function toEnglish(query) {
  const words = query.toLowerCase().replace(/[’`]/g, "'").split(/[\s,;.!?()"]+/).filter(Boolean);
  const out = [];
  let translated = 0;
  for (let i = 0; i < words.length;) {
    let hit = null;
    for (let n = Math.min(3, words.length - i); n >= 2 && !hit; n--) {
      const phrase = words.slice(i, i + n).join(' ');
      const t = DICT.get(phrase) || NORM.get(norm(phrase));
      if (t) hit = [t, n];
    }
    if (hit) { out.push(hit[0]); translated++; i += hit[1]; continue; }
    const w = words[i++];
    // articoli con apostrofo: "l'albero", "dell'acqua"
    const bare = w.replace(/^(?:[a-z]+')/, '');
    if (STOP.has(w) || STOP.has(bare) || !bare) continue;
    const t = lookup(bare) || lookup(w);
    if (t) { out.push(t); translated++; } else out.push(bare || w);
  }
  if (!translated) return null;
  return out.join(' ');
}

export const size = DICT.size;
