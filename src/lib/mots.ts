/**
 * La liste de mots dans laquelle les phrases secrètes sont tirées (§6.1).
 *
 * **512 mots exactement**, et le générateur en tire sept : 9 bits par mot, donc
 * 63 bits d'entropie. Assez pour que la phrase soit l'identité du compte à elle
 * seule, sans que personne ait à en inventer une — le §2 pose que le serveur ne
 * doit rien pouvoir lire, et une phrase choisie par un humain est ce qui casse
 * cette promesse en pratique.
 *
 * Chaque mot est en français, **sans accent** et sans trait d'union : la phrase
 * se recopie à la main sur un second appareil, souvent depuis un bout de papier,
 * et un accent mal saisi rendrait les notes illisibles sans rien expliquer.
 *
 * La liste est **figée**. En retirer ou en réordonner un seul mot ne casserait
 * rien — les phrases déjà créées restent valides puisque c'est le texte, pas
 * l'indice, qui dérive la clé — mais y ajouter des doublons casserait le compte
 * de 512 dont dépend l'entropie annoncée. Le test le vérifie.
 */
export const MOTS: readonly string[] = `
abeille agneau aigle alpaga anguille antilope autruche baleine
bison blaireau bouquetin brebis buffle canard carpe castor
cerf chamois chameau chaton cheval chevre chien chouette
cigale cigogne colibri corbeau couleuvre crabe crapaud crevette
dauphin dindon ecureuil elan escargot etalon faisan faucon
fourmi frelon gazelle gerbille girafe goeland grillon guepard
hamster hanneton hermine heron hibou huitre iguane jaguar
kangourou koala lamantin lapin levrier libellule lievre limace
lion loutre lynx macaque manchot marmotte merle mesange
morse mouette mouton mulet narval oiseau otarie ourson
panda panthere paon papillon perdrix perroquet phoque pigeon
pinson pintade poulain poussin puma python renard rhinoceros
rossignol sanglier sardine sauterelle scarabee serpent souris tapir
taupe taureau tigre tortue toucan truite vipere zebre
abricot amande ananas arachide artichaut asperge aubergine avocat
banane basilic betterave brocoli cacahuete cannelle carotte cassis
cerise champignon chataigne chicoree citron citrouille concombre coriandre
courgette cresson dattier echalote endive epinard estragon fenouil
figue fraise framboise fromage genievre gingembre girofle grenade
groseille haricot laitue lavande lentille luzerne mandarine mangue
marjolaine melon menthe mirabelle muscade myrtille navet noisette
noyer olive orange origan oseille panais potager pasteque
peche persil piment pistache poireau poivron pomme potiron
prune radis raisin reglisse rhubarbe romarin roquette safran
salade sarrasin sauge seigle sesame sorgho thym tomate
topinambour truffe vanille verveine acacia amandier aubepine aulne
bambou bouleau bruyere buis camelia capucine cedre chardon
charme chene clematite coquelicot cactus dahlia eglantier erable
eucalyptus figuier frene fuchsia genet ginkgo glycine hetre
houx iris jasmin jonquille laurier lierre lilas lupin
magnolia marronnier mangrove mimosa muguet myosotis narcisse nenuphar
noisetier ormeau orchidee ortie palmier pavot peuplier pin
pissenlit platane primevere renoncule roseau saule sequoia sorbier
sureau tilleul trefle tulipe vigne violette abside alcove
ancrage antenne appui arcade archipel armature atelier atrium
auvent balcon balustrade barrage bastion bateau bibliotheque bordure
boussole bougie boulon brique brouette cabane cabine cadran
cadre cahier calanque canal canot cargo carreau carte
cascade casque cathedrale caverne chalet chantier charpente chaumiere
cheminee chemin chapelle citadelle citerne clocher cloison colline
comptoir coquille cordage couloir coupole coursive crayon crique
cuisine digue dolmen donjon eclipse ecluse escalier estuaire
etage etang falaise fanal fenetre ferme flacon fontaine
forteresse fossile foyer galerie galet gouffre grange grotte
hameau hangar horloge jardin jetee lagune lampe lanterne
lavoir lucarne lueur marbre marche marecage marina mesa
meule miroir moulin muraille nacelle nappe navire nervure
niche obelisque ourlet palais palissade panneau parapet parvis
pavillon pergola perron phare piano pilier pinceau pirogue
piste plage plaine planche plateau poignee pont portail
poterie poutre prairie puits quai radeau rambarde rempart
ruelle ruisseau sablier sentier serrure signal socle sommet
soupape tapis terrasse toiture torrent tourbiere tourelle traineau
tunnel vallon vasque vergue verriere vestibule vitrail voilier
volet voute wagon aubade balade ballade berceuse cadence
carillon chorale clavier clarinette contrebasse cymbale fanfare flute
gamme guitare harmonie harpe hautbois mandoline melodie orchestre
orgue partition pupitre refrain rythme sonate soprano tambour
timbale trombone trompette violon xylophone accord archer atout
balise berceau bougeoir boutique brasier bruine brume cendre
chaleur clarte crepuscule embrun eclair etoile flocon foudre
galaxie gelee givre grele horizon lumiere clameur matin
nuage ombre orage ouragan planete pluie rosee sable
soleil tempete tonnerre vapeur vent verglas zenith zephyr
`
  .trim()
  .split(/\s+/)
