import type { Lang } from './i18n';

/** Privacy policy and terms of service, in the three app languages.
 *  Plain language on purpose: the people who rely on BN Kapital must be able to read and understand them.
 *  Every statement here must stay TRUE of the app: change the text when the app changes. */
export type LegalDoc = 'privacy' | 'terms' | 'delete';
export interface Section { h: string; p?: string[]; li?: string[] }
export interface LegalText { title: string; updated: string; intro: string; sections: Section[] }

export const LEGAL_VERSION = '2026-12-04';

const ht: Record<LegalDoc, LegalText> = {
  privacy: {
    title: 'Politik Konfidansyalite',
    updated: 'An aplikasyon depi 4 desanm 2026',
    intro: 'Biznis Nimerik Kapital ("BN Kapital", "nou") se yon aplikasyon Biznis Nimerik fè pou biznis ann Ayiti ki jere lajan moun: Ti Kanè, Sabotay, Kès Solidarite, Mikwo-kredi, Epay ak Kès Ekonomi. Paj sa a eksplike ki done nou kenbe, poukisa, ki moun ki ka wè yo, ak ki dwa ou genyen.',
    sections: [
      { h: '1. Ki moun ki responsab done yo', p: [
        'Biznis ki kreye yon kont sou BN Kapital la ("biznis la") responsab done kliyan li yo (non, telefòn, tranzaksyon). Se li ki deside kiyès li anrejistre ak poukisa.',
        'Biznis Nimerik responsab done kont biznis la (imèl, non biznis, abònman) epi li trete done kliyan yo sèlman pou bay sèvis la, dapre enstriksyon biznis la.'] },
      { h: '2. Ki done nou kolekte', li: [
        'Kont biznis la: imèl, non biznis, telefòn ak adrès (si ou mete yo), lang ak plan.',
        'Done kliyan biznis la: non, telefòn (si yo mete l), ak tout tranzaksyon finansye (depo, retrè, kotizasyon, prè, ranbousman, resi).',
        'Peman abònman: metòd la, nimewo moun ki voye a, nimewo tranzaksyon an, ak foto prèv peman an.',
        'Done teknik pou sekirite: adrès IP (pou limite atak), dat ak lè chak aksyon, ak yon jounal chanjman (odit).'] },
      { h: '3. Sa nou PA fè', li: [
        'Nou pa vann, nou pa lwe, nou pa pataje done ou yo pou piblisite.',
        'Nou pa itilize okenn zouti pou swiv ou (pa gen piblisite, pa gen "tracker" moun lòt konpayi).',
        'Nou pa janm mande modpas ou, kòd PIN ou, oswa kòd MonCash/NatCash ou.'] },
      { h: '4. Poukisa nou itilize done yo', li: [
        'Pou fè app la mache: anrejistre tranzaksyon, kalkile balans, bay resi ki ka verifye.',
        'Pou pwoteje lajan moun: anpeche fwod, kenbe yon istorik ki pa ka efase, verifye peman abònman.',
        'Pou kontakte w sou kont ou (sipò, abònman, mesaj enpòtan sou sekirite).'] },
      { h: '5. Kote done yo estoke', p: [
        'Done yo estoke sou sèvè Supabase (baz done) epi app la sèvi atravè Vercel. Koneksyon yo toujou chifre (HTTPS).',
        'Chak biznis wè sèlman pwòp done li: règ sekirite yo aplike dirèkteman nan baz done a, pa sèlman nan app la.',
        'Pou mache san entènèt, yon kopi done biznis la rete sou telefòn ou (nan navigatè a). Si w dekonekte oswa efase done navigatè a, kopi sa a efase; sa ki sou sèvè a rete.'] },
      { h: '6. Ki moun ki ka wè done yo', li: [
        'Biznis la: tout done pa li.',
        'Yon kliyan: sèlman pwòp kont li, atravè lyen pèsonèl biznis la ba li (biznis la ka anile lyen an).',
        'Nenpòt moun ki gen yon resi: li ka verifye resi sa a sèlman (non biznis, montan, dat, premye non kliyan an).',
        'Administratè Biznis Nimerik: sèlman sa ki nesesè pou sipò, verifye peman abònman, ak sekirite.',
        'Otorite: sèlman si yon lwa ann Ayiti oblije nou, epi nou ap avèti biznis la si lalwa pèmèt sa.'] },
      { h: '7. Konbyen tan nou kenbe done yo', p: [
        'Tranzaksyon finansye pa janm efase pandan kont lan ap mache: se konsa chak resi rete verifyab epi pèsonn pa ka chanje istwa a. Yon erè korije ak yon ranvèsman ki parèt klè.',
        'Si yon biznis mande pou fèmen kont li, nou kenbe done yo pou yon tan ki rezonab pou rezoud nenpòt diskisyon, epi apre sa nou efase oswa anonimize yo, sof si lalwa mande pou nou kenbe yo.'] },
      { h: '8. Dwa ou', li: [
        'Wè done ou yo epi jwenn yon kopi (rapò PDF/Excel disponib nan app la).',
        'Korije yon enfòmasyon ki pa bon (non, telefòn, adrès).',
        'Mande pou fèmen kont ou epi efase done ou yo, dapre pwen 7 la.',
        'Yon kliyan ki vle wè oswa korije done li dwe kontakte biznis li a an premye; si l pa jwenn repons, li ka ekri nou.'] },
      { h: '9. Sekirite', p: [
        'Kòd PIN oswa anprent pou aksyon sansib, chifraj koneksyon yo, izolasyon done chak biznis nan baz done a, limit sou tantativ repete, ak jounal odit. Okenn sistèm pa 100 % san risk: si nou dekouvri yon pwoblèm ki touche done ou, n ap avèti w san reta.'] },
      { h: '10. Timoun', p: ['App la fèt pou biznis. Yon kont biznis dwe kreye pa yon moun ki gen omwen 18 an.'] },
      { h: '11. Chanjman', p: ['Si nou chanje politik sa a, n ap mete dat la ajou epi n ap avèti w nan app la anvan chanjman enpòtan yo aplike.'] }
    ]
  },
  terms: {
    title: 'Kondisyon Itilizasyon',
    updated: 'An aplikasyon depi 4 desanm 2026',
    intro: 'Kondisyon sa yo se akò ant ou (biznis ki itilize BN Kapital) ak Biznis Nimerik. Lè w kreye yon kont oswa w itilize app la, ou dakò avè yo.',
    sections: [
      { h: '1. Sèvis la', p: [
        'BN Kapital se yon zouti pou jere ak dokimante aktivite finansye biznis ou: Ti Kanè, Sabotay, Kès Solidarite, Mikwo-kredi, Epay ak Kès Ekonomi.',
        'BN Kapital PA yon bank, PA kenbe lajan kliyan ou yo, epi PA fè transfè lajan. Lajan an rete anba responsablite biznis ou. App la anrejistre, kalkile epi bay resi.'] },
      { h: '2. Kont ou', li: [
        'Ou dwe gen omwen 18 an epi bay enfòmasyon ki vre.',
        'Ou responsab sekirite kont ou: modpas, kòd PIN, ak telefòn ou. Avèti nou touswit si w kwè yon moun antre nan kont ou.',
        'Chak tranzaksyon ki fèt nan kont ou konsidere kòm fèt pa biznis ou.'] },
      { h: '3. Responsablite biznis la', li: [
        'Respekte lwa ann Ayiti ki aplike pou aktivite ou (sitou pou prè ak epay), epi gen otorizasyon ki nesesè si lalwa mande l.',
        'Bay kliyan ou yo règ klè (frè, enterè, penalite, kondisyon retrè) anvan yo antre, epi respekte règ sa yo.',
        'Jwenn dakò kliyan ou yo pou anrejistre done yo, epi pwoteje yo.',
        'Pa itilize app la pou fwod, blanchiman lajan, oswa nenpòt aktivite ilegal.'] },
      { h: '4. Abònman ak peman', li: [
        'Esè gratis 15 jou pou tout kalite biznis: ou chwazi jiska 2 sèvis epi ou kreye 1 nan chak. Yon sèvis ki gen done pa ka retire. Pou plis sèvis, pran yon plan (Basic, Pro oswa Plus). Apre 15 jou yo, si pa gen abònman, kont lan pase an lekti sèlman: done ou yo rete, men ou pa ka ajoute nouvo tranzaksyon.',
        'Pri yo parèt nan app la (paj Abònman) an goud. Pou Binance Pay ak Meru, pri a kalkile an dola ameriken ak to referans BRH ki afiche a.',
        'Peman yo verifye pa yon administratè. Plan an aktive lè peman an konfime. Pa voye okenn lajan bay moun ki pa sou paj ofisyèl Abònman an.',
        'Si w fè yon erè nan yon peman, kontakte sipò a pi vit posib ak prèv la; chak ka ap egzamine.'] },
      { h: '5. Done ak resi', p: [
        'Tranzaksyon yo pa ka efase; yon erè korije ak yon ranvèsman ki parèt klè. Se sa ki fè resi yo serye.',
        'Ou rete pwopriyetè done biznis ou. Ou ka ekspòte yo (PDF/Excel) nenpòt lè pandan kont lan aktif. Gade Politik Konfidansyalite a pou plis detay.'] },
      { h: '6. Disponiblite', p: [
        'Nou fè tout efò pou app la toujou disponib epi pou done yo pa janm pèdi, men gen moman antretyen oswa pwoblèm entènèt ki ka rive. Ak plan peye yo, app la kontinye mache san entènèt epi l ap senkwonize lè koneksyon an tounen.'] },
      { h: '7. Limit responsablite', p: [
        'BN Kapital ba w zouti pou kalkile ak dokimante. Desizyon finansye yo (bay yon prè, aksepte yon manm, peye yon asistans) se desizyon biznis la. Nan limit lalwa pèmèt, Biznis Nimerik pa responsab pèt ki soti nan desizyon sa yo, nan yon move itilizasyon, oswa nan yon kont ki pa t byen pwoteje.'] },
      { h: '8. Sispansyon ak fèmti', li: [
        'Ou ka sispann itilize app la nenpòt lè epi mande pou fèmen kont ou.',
        'Nou ka sispann yon kont ki itilize pou fwod oswa aktivite ilegal, oswa ki mete lòt itilizatè an danje. Si sa posib, n ap avèti w anvan epi eksplike w poukisa.'] },
      { h: '9. Chanjman', p: ['Nou ka mete kondisyon sa yo ajou. N ap avèti w nan app la anvan chanjman enpòtan yo aplike. Si w kontinye itilize app la apre sa, sa vle di ou dakò.'] },
      { h: '10. Lwa ki aplike', p: ['Kondisyon sa yo swiv lwa Repiblik d Ayiti. Anvan nenpòt pwosedi, n ap toujou eseye rezoud pwoblèm nan ansanm, alamyab.'] }
    ]
  },
  delete: {
    "title": "Efase kont ou",
    "updated": "An aplikasyon depi 9 desanm 2026",
    "intro": "Paj sa a eksplike kijan pou mande Biznis Nimerik efase kont ou nan BN Kapital (Biznis Nimerik Kapital) ak done ki mache avè l, menm si ou pa gen app la ankò.",
    "sections": [
      {
        "h": "1. Nan app la (pi rapid)",
        "li": [
          "Louvri BN Kapital epi konekte.",
          "Ale nan Paramèt, desann jiska \"Efase kont mwen\".",
          "Peze \"Mande pou efase kont mwen\", ekri yon rezon si ou vle, epi voye.",
          "Demann lan rive dirèkteman kote Biznis Nimerik. Pwopriyetè a ka anile l toutotan nou poko trete l."
        ]
      },
      {
        "h": "2. San app la",
        "p": [
          "Ekri nou nan adrès imèl ki anba a, ak menm imèl kont ou a, epi mete non biznis la. N ap verifye se ou ki mèt kont lan anvan nou efase anyen."
        ]
      },
      {
        "h": "3. Sa nou efase",
        "li": [
          "Kont biznis la: imèl, non biznis, telefòn, adrès, logo, paramèt, ekip ak aksè yo.",
          "Done kliyan biznis la: non, telefòn, nòt, paj pèsonèl ak konvèsasyon yo.",
          "Tranzaksyon yo ak foto prèv peman yo.",
          "Si se yon manm ekip ki mande: sèlman kont pa li ak aksè li; done biznis la rete pou pwopriyetè a."
        ]
      },
      {
        "h": "4. Sa nou ka kenbe pou yon tan",
        "li": [
          "Peman abònman ak fakti pou Biznis Nimerik, si lalwa oblije nou kenbe yo (kontablite).",
          "Jounal sekirite (odit) pou rezoud yon fwod oswa yon diskisyon, pandan 90 jou maksimòm, apre sa yo efase."
        ]
      },
      {
        "h": "5. Delè",
        "p": [
          "Nou trete chak demann nan 30 jou maksimòm epi nou ekri w lè sa fini. Efasman an definitif: telechaje rapò PDF/Excel ou yo anvan."
        ]
      }
    ]
  }
};

const fr: Record<LegalDoc, LegalText> = {
  privacy: {
    title: 'Politique de confidentialité',
    updated: 'En vigueur depuis le 4 décembre 2026',
    intro: 'Biznis Nimerik Kapital (« BN Kapital », « nous ») est une application de Biznis Nimerik conçue pour les entreprises haïtiennes qui gèrent l’argent de personnes : Ti Kanè, Sabotay, Caisse de solidarité, Microcrédit, Épargne et Caisse d’économie. Cette page explique quelles données nous gardons, pourquoi, qui peut les voir et quels sont vos droits.',
    sections: [
      { h: '1. Qui est responsable des données', p: [
        'L’entreprise qui crée un compte sur BN Kapital (« l’entreprise ») est responsable des données de ses clients (nom, téléphone, transactions). C’est elle qui décide qui elle enregistre et pourquoi.',
        'Biznis Nimerik est responsable des données du compte de l’entreprise (e-mail, nom, abonnement) et ne traite les données des clients que pour fournir le service, selon les instructions de l’entreprise.'] },
      { h: '2. Données collectées', li: [
        'Compte de l’entreprise : e-mail, nom de l’entreprise, téléphone et adresse (si renseignés), langue et formule.',
        'Données des clients de l’entreprise : nom, téléphone (si renseigné) et toutes les opérations financières (dépôts, retraits, cotisations, prêts, remboursements, reçus).',
        'Paiement de l’abonnement : moyen utilisé, numéro de l’expéditeur, numéro de transaction et photo de la preuve de paiement.',
        'Données techniques de sécurité : adresse IP (pour limiter les attaques), date et heure de chaque action et un journal des modifications (audit).'] },
      { h: '3. Ce que nous ne faisons PAS', li: [
        'Nous ne vendons, ne louons et ne partageons pas vos données à des fins publicitaires.',
        'Nous n’utilisons aucun outil de pistage (pas de publicité, pas de traceurs tiers).',
        'Nous ne vous demanderons jamais votre mot de passe, votre code PIN ou votre code MonCash/NatCash.'] },
      { h: '4. Pourquoi nous utilisons les données', li: [
        'Faire fonctionner l’application : enregistrer les opérations, calculer les soldes, émettre des reçus vérifiables.',
        'Protéger l’argent des personnes : prévenir la fraude, conserver un historique non effaçable, vérifier les paiements d’abonnement.',
        'Vous contacter au sujet de votre compte (support, abonnement, messages importants de sécurité).'] },
      { h: '5. Où sont stockées les données', p: [
        'Les données sont stockées sur les serveurs de Supabase (base de données) et l’application est servie par Vercel. Les connexions sont toujours chiffrées (HTTPS).',
        'Chaque entreprise ne voit que ses propres données : les règles de sécurité sont appliquées directement dans la base de données, pas seulement dans l’application.',
        'Pour fonctionner sans internet, une copie des données de l’entreprise reste sur votre téléphone (dans le navigateur). Si vous vous déconnectez ou effacez les données du navigateur, cette copie est supprimée ; celle du serveur demeure.'] },
      { h: '6. Qui peut voir les données', li: [
        'L’entreprise : toutes ses données.',
        'Un client : uniquement son propre compte, via le lien personnel que l’entreprise lui remet (l’entreprise peut annuler ce lien).',
        'Toute personne qui détient un reçu : elle peut vérifier ce reçu seulement (nom de l’entreprise, montant, date, prénom du client).',
        'Les administrateurs de Biznis Nimerik : uniquement ce qui est nécessaire au support, à la vérification des abonnements et à la sécurité.',
        'Les autorités : uniquement si une loi haïtienne nous y oblige ; nous en informerons l’entreprise si la loi le permet.'] },
      { h: '7. Durée de conservation', p: [
        'Les opérations financières ne sont jamais effacées tant que le compte est actif : c’est ce qui garantit que chaque reçu reste vérifiable et que personne ne peut réécrire l’historique. Une erreur se corrige par une annulation visible.',
        'Si une entreprise demande la fermeture de son compte, nous gardons les données le temps raisonnable nécessaire pour régler un éventuel litige, puis nous les supprimons ou les anonymisons, sauf obligation légale de conservation.'] },
      { h: '8. Vos droits', li: [
        'Consulter vos données et en obtenir une copie (rapports PDF/Excel dans l’application).',
        'Corriger une information inexacte (nom, téléphone, adresse).',
        'Demander la fermeture de votre compte et l’effacement de vos données, selon le point 7.',
        'Un client qui souhaite consulter ou corriger ses données s’adresse d’abord à son entreprise ; sans réponse, il peut nous écrire.'] },
      { h: '9. Sécurité', p: [
        'Code PIN ou empreinte pour les actions sensibles, connexions chiffrées, isolation des données de chaque entreprise dans la base, limitation des tentatives répétées et journal d’audit. Aucun système n’est sans risque : si nous découvrons un incident touchant vos données, nous vous préviendrons sans délai.'] },
      { h: '10. Mineurs', p: ['L’application est destinée aux entreprises. Un compte doit être créé par une personne d’au moins 18 ans.'] },
      { h: '11. Modifications', p: ['Si nous modifions cette politique, nous mettrons la date à jour et vous préviendrons dans l’application avant l’entrée en vigueur des changements importants.'] }
    ]
  },
  terms: {
    title: 'Conditions d’utilisation',
    updated: 'En vigueur depuis le 4 décembre 2026',
    intro: 'Ces conditions constituent l’accord entre vous (l’entreprise qui utilise BN Kapital) et Biznis Nimerik. En créant un compte ou en utilisant l’application, vous les acceptez.',
    sections: [
      { h: '1. Le service', p: [
        'BN Kapital est un outil pour gérer et documenter l’activité financière de votre entreprise : Ti Kanè, Sabotay, Caisse de solidarité, Microcrédit, Épargne et Caisse d’économie.',
        'BN Kapital n’est PAS une banque, ne détient PAS l’argent de vos clients et n’effectue PAS de transferts. L’argent reste sous la responsabilité de votre entreprise. L’application enregistre, calcule et émet des reçus.'] },
      { h: '2. Votre compte', li: [
        'Vous devez avoir au moins 18 ans et fournir des informations exactes.',
        'Vous êtes responsable de la sécurité de votre compte : mot de passe, code PIN et téléphone. Prévenez-nous immédiatement si vous pensez qu’une autre personne y a accédé.',
        'Toute opération effectuée depuis votre compte est réputée faite par votre entreprise.'] },
      { h: '3. Responsabilités de l’entreprise', li: [
        'Respecter les lois haïtiennes applicables à votre activité (notamment pour le crédit et l’épargne) et détenir les autorisations requises le cas échéant.',
        'Communiquer des règles claires à vos clients (frais, intérêts, pénalités, conditions de retrait) avant leur adhésion, et les respecter.',
        'Obtenir l’accord de vos clients pour enregistrer leurs données et protéger celles-ci.',
        'Ne pas utiliser l’application pour la fraude, le blanchiment d’argent ou toute activité illégale.'] },
      { h: '4. Abonnement et paiement', li: [
        'Essai gratuit de 15 jours pour tout type d’entreprise : jusqu’à 2 services, avec 1 élément de chacun. Un service qui contient des données ne peut pas être retiré. Pour plus de services, choisissez une formule (Basic, Pro ou Plus). Après les 15 jours, sans abonnement, le compte passe en lecture seule : vos données restent, mais vous ne pouvez plus ajouter d’opérations.',
        'Les prix sont affichés dans l’application (page Abonnement) en gourdes. Pour Binance Pay et Meru, le prix est calculé en dollars américains au taux de référence BRH affiché.',
        'Les paiements sont vérifiés par un administrateur. La formule est activée une fois le paiement confirmé. N’envoyez jamais d’argent à une personne qui ne figure pas sur la page officielle Abonnement.',
        'En cas d’erreur de paiement, contactez le support au plus vite avec la preuve ; chaque cas sera examiné.'] },
      { h: '5. Données et reçus', p: [
        'Les opérations ne peuvent pas être effacées ; une erreur se corrige par une annulation visible. C’est ce qui rend les reçus fiables.',
        'Vous restez propriétaire des données de votre entreprise. Vous pouvez les exporter (PDF/Excel) à tout moment tant que le compte est actif. Voir la Politique de confidentialité pour plus de détails.'] },
      { h: '6. Disponibilité', p: [
        'Nous faisons tout notre possible pour que l’application reste disponible et que les données ne soient jamais perdues, mais des maintenances ou des coupures internet peuvent survenir. Avec les formules payantes, l’application continue de fonctionner hors ligne et se synchronise au retour de la connexion.'] },
      { h: '7. Limitation de responsabilité', p: [
        'BN Kapital vous fournit des outils de calcul et de documentation. Les décisions financières (accorder un prêt, accepter un membre, verser une aide) appartiennent à l’entreprise. Dans la limite permise par la loi, Biznis Nimerik n’est pas responsable des pertes résultant de ces décisions, d’une mauvaise utilisation ou d’un compte mal protégé.'] },
      { h: '8. Suspension et fermeture', li: [
        'Vous pouvez cesser d’utiliser l’application à tout moment et demander la fermeture de votre compte.',
        'Nous pouvons suspendre un compte utilisé pour la fraude ou une activité illégale, ou qui met d’autres utilisateurs en danger. Lorsque c’est possible, nous vous préviendrons et vous en expliquerons la raison.'] },
      { h: '9. Modifications', p: ['Nous pouvons mettre ces conditions à jour. Nous vous préviendrons dans l’application avant l’entrée en vigueur des changements importants. Continuer à utiliser l’application vaut acceptation.'] },
      { h: '10. Droit applicable', p: ['Ces conditions sont régies par le droit de la République d’Haïti. Avant toute procédure, nous chercherons toujours une solution à l’amiable.'] }
    ]
  },
  delete: {
    "title": "Supprimer votre compte",
    "updated": "En vigueur depuis le 9 décembre 2026",
    "intro": "Cette page explique comment demander à Biznis Nimerik de supprimer votre compte BN Kapital (Biznis Nimerik Kapital) et les données associées, même si vous n’avez plus l’application.",
    "sections": [
      {
        "h": "1. Dans l’application (le plus rapide)",
        "li": [
          "Ouvrez BN Kapital et connectez-vous.",
          "Allez dans Paramètres, jusqu’à « Supprimer mon compte ».",
          "Touchez « Demander la suppression de mon compte », ajoutez une raison si vous le souhaitez, puis envoyez.",
          "La demande arrive directement chez Biznis Nimerik. Le propriétaire peut l’annuler tant qu’elle n’est pas traitée."
        ]
      },
      {
        "h": "2. Sans l’application",
        "p": [
          "Écrivez-nous à l’adresse e-mail ci-dessous, depuis l’e-mail de votre compte, en indiquant le nom de l’entreprise. Nous vérifions que vous êtes bien titulaire du compte avant toute suppression."
        ]
      },
      {
        "h": "3. Ce que nous supprimons",
        "li": [
          "Le compte de l’entreprise : e-mail, nom, téléphone, adresse, logo, paramètres, équipe et accès.",
          "Les données des clients de l’entreprise : noms, téléphones, notes, pages personnelles et conversations.",
          "Les transactions et les photos de preuve de paiement.",
          "Si un membre de l’équipe fait la demande : seulement son compte et son accès ; les données de l’entreprise restent au propriétaire."
        ]
      },
      {
        "h": "4. Ce que nous pouvons garder un temps",
        "li": [
          "Les paiements d’abonnement et factures de Biznis Nimerik, si la loi nous oblige à les conserver (comptabilité).",
          "Le journal de sécurité (audit) pour traiter une fraude ou un litige, 90 jours au maximum, puis il est supprimé."
        ]
      },
      {
        "h": "5. Délai",
        "p": [
          "Chaque demande est traitée sous 30 jours maximum et nous vous écrivons une fois terminé. La suppression est définitive : téléchargez vos rapports PDF/Excel avant."
        ]
      }
    ]
  }
};

const en: Record<LegalDoc, LegalText> = {
  privacy: {
    title: 'Privacy Policy',
    updated: 'Effective December 4, 2026',
    intro: 'Biznis Nimerik Kapital ("BN Kapital", "we") is an app by Biznis Nimerik for Haitian businesses that manage people’s money: Ti Kanè, Sabotay, Solidarity Fund, Microcredit, Savings and Goal Savings. This page explains what data we keep, why, who can see it and what your rights are.',
    sections: [
      { h: '1. Who is responsible for the data', p: [
        'The business that creates an account on BN Kapital ("the business") is responsible for its clients’ data (name, phone, transactions). It decides whom it records and why.',
        'Biznis Nimerik is responsible for the business account data (e-mail, business name, subscription) and processes client data only to provide the service, on the business’s instructions.'] },
      { h: '2. Data we collect', li: [
        'Business account: e-mail, business name, phone and address (if provided), language and plan.',
        'The business’s client data: name, phone (if provided) and every financial transaction (deposits, withdrawals, contributions, loans, repayments, receipts).',
        'Subscription payments: method, sender number, transaction number and a photo of the payment proof.',
        'Technical security data: IP address (to limit attacks), date and time of each action, and a change log (audit trail).'] },
      { h: '3. What we do NOT do', li: [
        'We do not sell, rent or share your data for advertising.',
        'We use no tracking tools (no ads, no third-party trackers).',
        'We will never ask for your password, your PIN or your MonCash/NatCash code.'] },
      { h: '4. Why we use the data', li: [
        'To run the app: record transactions, compute balances, issue verifiable receipts.',
        'To protect people’s money: prevent fraud, keep a history that cannot be erased, verify subscription payments.',
        'To contact you about your account (support, subscription, important security notices).'] },
      { h: '5. Where the data is stored', p: [
        'Data is stored on Supabase servers (database) and the app is served by Vercel. Connections are always encrypted (HTTPS).',
        'Each business sees only its own data: security rules are enforced inside the database itself, not only in the app.',
        'To work offline, a copy of the business’s data stays on your phone (in the browser). Signing out or clearing browser data removes that copy; the server copy remains.'] },
      { h: '6. Who can see the data', li: [
        'The business: all of its data.',
        'A client: only their own account, through the personal link the business gives them (the business can revoke it).',
        'Anyone holding a receipt: can verify that receipt only (business name, amount, date, client’s first name).',
        'Biznis Nimerik administrators: only what is needed for support, subscription verification and security.',
        'Authorities: only when Haitian law requires it; we will inform the business when the law allows.'] },
      { h: '7. How long we keep data', p: [
        'Financial transactions are never erased while the account is active: this keeps every receipt verifiable and prevents anyone from rewriting history. A mistake is corrected with a visible reversal.',
        'If a business asks to close its account, we keep the data for a reasonable period to settle any dispute, then delete or anonymise it, unless the law requires us to keep it.'] },
      { h: '8. Your rights', li: [
        'See your data and get a copy (PDF/Excel reports in the app).',
        'Correct inaccurate information (name, phone, address).',
        'Ask to close your account and erase your data, as described in section 7.',
        'A client who wants to see or correct their data should first contact their business; without an answer, they may write to us.'] },
      { h: '9. Security', p: [
        'PIN or fingerprint for sensitive actions, encrypted connections, per-business data isolation in the database, limits on repeated attempts and an audit log. No system is risk-free: if we discover an incident affecting your data, we will tell you without delay.'] },
      { h: '10. Minors', p: ['The app is meant for businesses. An account must be created by a person aged 18 or over.'] },
      { h: '11. Changes', p: ['If we change this policy we will update the date and notify you in the app before important changes take effect.'] }
    ]
  },
  terms: {
    title: 'Terms of Service',
    updated: 'Effective December 4, 2026',
    intro: 'These terms are the agreement between you (the business using BN Kapital) and Biznis Nimerik. By creating an account or using the app you accept them.',
    sections: [
      { h: '1. The service', p: [
        'BN Kapital is a tool to manage and document your business’s financial activity: Ti Kanè, Sabotay, Solidarity Fund, Microcredit, Savings and Goal Savings.',
        'BN Kapital is NOT a bank, does NOT hold your clients’ money and does NOT transfer money. The money remains the responsibility of your business. The app records, computes and issues receipts.'] },
      { h: '2. Your account', li: [
        'You must be at least 18 and provide accurate information.',
        'You are responsible for your account’s security: password, PIN and phone. Tell us at once if you believe someone else has accessed it.',
        'Every transaction made from your account is deemed made by your business.'] },
      { h: '3. The business’s responsibilities', li: [
        'Comply with Haitian laws that apply to your activity (especially lending and savings) and hold any required authorisation.',
        'Give your clients clear rules (fees, interest, penalties, withdrawal conditions) before they join, and follow them.',
        'Obtain your clients’ consent to record their data, and protect it.',
        'Never use the app for fraud, money laundering or any illegal activity.'] },
      { h: '4. Subscription and payment', li: [
        'Free 15-day trial for every type of business: up to 2 services, with 1 item of each. A service that holds data cannot be removed. For more services, pick a plan (Basic, Pro or Plus). After the 15 days, without a subscription, the account becomes read-only: your data stays, but you cannot add transactions.',
        'Prices are shown in the app (Subscription page) in gourdes. For Binance Pay and Meru, the price is computed in US dollars at the displayed BRH reference rate.',
        'Payments are verified by an administrator. The plan is activated once the payment is confirmed. Never send money to anyone who is not listed on the official Subscription page.',
        'If you make a payment mistake, contact support as soon as possible with the proof; every case will be reviewed.'] },
      { h: '5. Data and receipts', p: [
        'Transactions cannot be erased; a mistake is corrected with a visible reversal. This is what makes receipts trustworthy.',
        'You remain the owner of your business data. You can export it (PDF/Excel) at any time while the account is active. See the Privacy Policy for details.'] },
      { h: '6. Availability', p: [
        'We do our best to keep the app available and never lose data, but maintenance or internet outages can happen. On paid plans the app keeps working offline and syncs when the connection returns.'] },
      { h: '7. Limitation of liability', p: [
        'BN Kapital gives you tools to compute and document. Financial decisions (granting a loan, accepting a member, paying aid) belong to the business. To the extent permitted by law, Biznis Nimerik is not liable for losses caused by those decisions, by misuse, or by a poorly protected account.'] },
      { h: '8. Suspension and closure', li: [
        'You may stop using the app at any time and ask to close your account.',
        'We may suspend an account used for fraud or illegal activity, or that endangers other users. Where possible we will warn you first and explain why.'] },
      { h: '9. Changes', p: ['We may update these terms. We will notify you in the app before important changes take effect. Continuing to use the app means you accept them.'] },
      { h: '10. Governing law', p: ['These terms are governed by the laws of the Republic of Haiti. Before any proceedings, we will always first try to settle the matter amicably.'] }
    ]
  },
  delete: {
    "title": "Delete your account",
    "updated": "Effective December 9, 2026",
    "intro": "This page explains how to ask Biznis Nimerik to delete your BN Kapital (Biznis Nimerik Kapital) account and its data, even if you no longer have the app.",
    "sections": [
      {
        "h": "1. In the app (fastest)",
        "li": [
          "Open BN Kapital and sign in.",
          "Go to Settings and scroll to \"Delete my account\".",
          "Tap \"Request account deletion\", add a reason if you like, and send.",
          "The request reaches Biznis Nimerik directly. The owner can cancel it until it is processed."
        ]
      },
      {
        "h": "2. Without the app",
        "p": [
          "Email us at the address below from your account email and give the business name. We confirm you own the account before deleting anything."
        ]
      },
      {
        "h": "3. What we delete",
        "li": [
          "The business account: email, business name, phone, address, logo, settings, team and access.",
          "The business clients’ data: names, phones, notes, personal pages and conversations.",
          "Transactions and payment proof photos.",
          "If a team member asks: only their own account and access; the business data stays with the owner."
        ]
      },
      {
        "h": "4. What we may keep for a while",
        "li": [
          "Subscription payments and invoices to Biznis Nimerik, where the law requires us to keep them (accounting).",
          "Security (audit) logs to handle fraud or a dispute, for 90 days at most, then deleted."
        ]
      },
      {
        "h": "5. Timing",
        "p": [
          "We process every request within 30 days at most and write to you when it is done. Deletion is final: download your PDF/Excel reports first."
        ]
      }
    ]
  }
};

export const LEGAL: Record<Lang, Record<LegalDoc, LegalText>> = { ht, fr, en };
