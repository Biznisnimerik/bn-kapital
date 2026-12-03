import { ui } from '../../lib/state/ui.svelte';

/** Strings of the admin control panel only (kept apart from the business app dictionaries). */
const ht = {
  menu: 'Meni', hi_m: 'Bonjou', hi_a: 'Bon apremidi', hi_e: 'Bonswa', hero_sub: 'Men sa k ap pase sou platfòm nan jodi a.', title: 'Panèl kontwòl', subtitle: 'Biznis Nimerik Kapital · Admin',
  nav_dash: 'Tablo bò', nav_pay: 'Peman', nav_biz: 'Biznis yo', nav_plans: 'Plan & pri', nav_app: 'Paramèt app', nav_methods: 'Nimewo peman', nav_admins: 'Administratè', nav_journal: 'Jounal',
  g_platform: 'Platfòm', g_config: 'Konfigirasyon', g_security: 'Sekirite',
  refresh: 'Rafrechi', updated: 'Mizajou {t}', signout: 'Dekonekte', business_app: 'App biznis mwen', theme: 'Tèm', offline: 'Panèl la mande entènèt.', forbidden: 'Kont sa a pa administratè platfòm.', loading: 'Chajman…', retry: 'Eseye ankò', error: 'Done yo pa rive chaje.',
  needs_migration: 'Baz done a poko gen dènye mizajou a. Kouri migrasyon 20261202120000_admin_console.sql nan Supabase SQL Editor.',
  // alerts
  al_no_methods: 'Okenn nimewo peman pa aktif: biznis yo PA KA peye kounye a.', al_no_methods_go: 'Konfigire MonCash / NatCash',
  al_pending: '{n} peman ap tann verifikasyon ({amount}).', al_pending_go: 'Verifye yo',
  al_expiring: '{n} abònman ap ekspire nan 7 jou.', al_trial_end: '{n} esè ap fini nan 3 jou.', al_see: 'Wè lis la',
  // KPIs
  k_rev_month: 'Revni mwa sa a', k_rev_total: 'Revni total', k_mrr: 'vs mwa pase', k_businesses: 'Biznis enskri', k_new: 'nouvo mwa sa a',
  k_paid: 'Abònman aktif', k_conv: 'konvèsyon esè → peye', k_trial: 'An esè', k_trial_over: 'esè fini san peye', k_active30: 'Aktif (30 jou)', k_active7: 'aktif 7 dènye jou',
  k_pending: 'Peman k ap tann', k_suspended: 'Sispann', k_grace: 'nan peryòd gras', k_expired: 'ekspire',
  k_clients: 'Patisipan', k_tikane: 'Ti Kanè', k_sabotay: 'Sabotay', k_tx: 'Tranzaksyon', k_tx_month: 'mwa sa a', k_volume: 'Lajan biznis yo kolekte', k_volume_month: 'mwa sa a', k_fees: 'Frè biznis yo touche',
  ch_revenue: 'Revni abònman pa mwa (HTG)', ch_signups: 'Nouvo biznis pa mwa', ch_tx: 'Tranzaksyon pa mwa', ch_days: 'Tranzaksyon chak jou (30 dènye jou)', ch_active_days: 'Biznis aktif chak jou',
  ch_plans: 'Repatisyon plan yo', ch_table: 'Wè tablo a', ch_chart: 'Wè grafik la', ch_month: 'Mwa', ch_day: 'Jou', ch_value: 'Valè',
  top: 'Biznis ki pi aktif (30 jou)', top_empty: 'Poko gen aktivite.', health: 'Sante platfòm nan', funnel: 'Esè → Abònman',
  // payments
  p_pending: 'Ap tann', p_approved: 'Aprouve', p_rejected: 'Refize', p_all: 'Tout', p_none: 'Pa gen peman nan lis sa a.',
  p_business: 'Biznis', p_plan: 'Plan', p_amount: 'Montan', p_method: 'Metòd', p_ref: 'ID tranzaksyon', p_phone: 'Telefòn ki voye', p_date: 'Dat', p_status: 'Eta',
  p_proof: 'Prèv', p_open: 'Verifye', p_approve: 'Aprouve epi aktive plan an', p_reject: 'Refize', p_reason: 'Rezon (biznis la ap wè l)', p_check: 'Tcheke ID sa a nan istorik MonCash/NatCash ou anvan ou aprouve. Lè ou aprouve, plan an aktive otomatikman.',
  p_reviewed_by: 'Trete pa {who} {when}', p_approved_ok: 'Peman aprouve, plan an aktive.', p_rejected_ok: 'Peman refize.', p_months: '{n} mwa', p_export: 'Ekspòte CSV', p_proof_missing: 'Foto a pa jwenn.',
  // businesses
  b_search: 'Chèche non, imèl, telefòn…', b_all: 'Tout', b_trial: 'An esè', b_trial_over: 'Esè fini', b_paid: 'Peye', b_expiring: 'Ap ekspire', b_grace: 'Gras', b_expired: 'Ekspire', b_suspended: 'Sispann',
  b_sort: 'Klase', s_new: 'Pi nouvo', s_activity: 'Dènye aktivite', s_tx: 'Plis tranzaksyon', s_expiry: 'Ekspirasyon', s_paid: 'Plis peye', s_name: 'Non A→Z',
  b_name: 'Biznis', b_owner: 'Pwopriyetè', b_status: 'Eta', b_plan: 'Plan', b_until: 'Jiska', b_people: 'Moun', b_tx: 'Tranz.', b_last: 'Dènye aktivite', b_paid_total: 'Peye', b_count: '{n} biznis', b_more: 'Chaje plis', b_none: 'Okenn biznis pa koresponn.', b_export: 'Ekspòte CSV', b_never: 'janm',
  // business detail
  d_back: 'Tout biznis yo', d_overview: 'Rezime', d_contact: 'Kontak', d_created: 'Enskri', d_last_login: 'Dènye koneksyon', d_activity: 'Aktivite', d_volume: 'Lajan kolekte', d_fees: 'Frè touche', d_tx30: 'tranz. 30 dènye jou',
  d_sub: 'Abònman', d_plan: 'Plan', d_expires: 'Ekspire', d_trial_end: 'Fen esè a', d_quick: 'Ajoute rapid', d_save_sub: 'Anrejistre abònman an', d_suspend: 'Sispann biznis sa a', d_suspend_help: 'Biznis la vin an lekti sèlman: li pa ka antre okenn done ankò.', d_unsuspend: 'Reyaktive biznis la',
  d_message: 'Mesaj pou biznis la', d_message_help: 'Li parèt an tèt app biznis la jiskaske ou efase l.', d_message_ph: 'Egz.: Abònman ou ap fini vandredi. Peye pou pa pèdi aksè.', d_send: 'Pibliye mesaj la', d_clear: 'Efase',
  d_note: 'Nòt prive (sèlman admin yo wè l)', d_note_ph: 'Egz.: Rele l lendi pou peman an.', d_save_note: 'Anrejistre nòt la',
  d_payments: 'Istorik peman', d_history: 'Istorik chanjman', d_no_payments: 'Okenn peman.', d_no_history: 'Okenn chanjman.', d_email: 'Ekri', d_call: 'Rele', d_whatsapp: 'WhatsApp',
  d_address: 'Adrès', d_system: 'sistèm', d_confirm_suspend: 'Konfime: sispann {name}?',
  // plans
  pl_help: 'Chanjman yo aplike touswit pou tout biznis ki sou plan sa a (pri pou pwochen peman yo, limit yo pou mwa a).', pl_name: 'Non', pl_price: 'Pri pa mwa (HTG)', pl_tk: 'Ti Kanè pa mwa', pl_sb: 'Sabotay pa mwa',
  pl_offline: 'Mache san entènèt', pl_links: 'Paj kliyan (lyen patisipan)', pl_save: 'Anrejistre {name}', pl_count: '{n} biznis sou plan sa a',
  // app settings
  st_announce: 'Anons pou tout itilizatè yo', st_announce_help: 'Mesaj sa a parèt an tèt app la pou TOUT biznis yo (antretyen, nouvo fonksyon, pwomosyon…). Kite l vid pou retire l.',
  st_level: 'Kalite', st_info: 'Enfòmasyon', st_warn: 'Avètisman', st_preview: 'Apèsi', st_trial: 'Dire esè gratis (jou)', st_trial_help: 'Pou nouvo biznis ki enskri apati kounye a.',
  st_signups: 'Nouvo enskripsyon louvri', st_signups_help: 'Si ou fèmen l, pèsonn pa ka kreye yon nouvo biznis (sa ki la deja kontinye travay).',
  st_support: 'Kontak sipò (parèt nan app la ak sou paj peman an)', st_phone: 'Telefòn', st_whatsapp: 'WhatsApp (nimewo)', st_email: 'Imèl', st_save: 'Anrejistre paramèt yo', st_last: 'Dènye chanjman: {when}',
  st_access: 'Aksè', st_growth: 'Kwasans',
  // methods
  m_help: 'Nimewo kote biznis yo voye lajan abònman an. Yon metòd dwe aktif pou bouton peman an mache.', m_number: 'Nimewo kont lan', m_name: 'Non sou kont lan', m_instr: 'Enstriksyon pou moun k ap peye', m_instr_ph: 'Egz.: Mete non biznis ou nan nòt transfè a. Nou verifye nan 24 è.',
  m_active: 'Aktif (biznis yo ka peye ak li)', m_save: 'Anrejistre', m_on: 'Aktif', m_off: 'Pa aktif', m_need_number: 'Antre yon nimewo (omwen 8 chif) anvan ou aktive l.',
  // admins
  a_help: 'Yon administratè gen tout pouvwa sou platfòm nan. Moun nan dwe gen yon kont deja (enskri nan app la).', a_email: 'Imèl kont lan', a_add: 'Ajoute admin', a_remove: 'Retire', a_you: 'ou menm', a_confirm: 'Retire {email} kòm admin?',
  // journal
  j_help: 'Tout aksyon admin yo: plan, peman, sispansyon, paramèt.', j_when: 'Lè', j_who: 'Kiyès', j_what: 'Kisa', j_target: 'Sou', j_more: 'Chaje plis', j_none: 'Jounal la vid.',
  ja_plan: 'Plan chanje', ja_suspend: 'Sispansyon', ja_unsuspend: 'Reyaktivasyon', ja_message: 'Mesaj biznis', ja_profile: 'Profil biznis', ja_pay_new: 'Nouvo peman', ja_pay_ok: 'Peman aprouve', ja_pay_no: 'Peman refize',
  ja_admin_add: 'Admin ajoute', ja_admin_remove: 'Admin retire', ja_settings: 'Paramèt app', ja_plan_cfg: 'Plan & pri', ja_method: 'Nimewo peman', ja_other: 'Chanjman',
  saved: 'Anrejistre.', cancel: 'Anile', confirm: 'Konfime', close: 'Fèmen', days: 'jou', yes: 'Wi', no: 'Non'
} as const;
type K = keyof typeof ht;

const fr: Record<K, string> = {
  menu: 'Menu', hi_m: 'Bonjour', hi_a: 'Bon après-midi', hi_e: 'Bonsoir', hero_sub: 'Voici ce qui se passe sur la plateforme aujourd’hui.', title: 'Panneau de contrôle', subtitle: 'Biznis Nimerik Kapital · Admin',
  nav_dash: 'Tableau de bord', nav_pay: 'Paiements', nav_biz: 'Entreprises', nav_plans: 'Forfaits & prix', nav_app: 'Réglages de l’app', nav_methods: 'Numéros de paiement', nav_admins: 'Administrateurs', nav_journal: 'Journal',
  g_platform: 'Plateforme', g_config: 'Configuration', g_security: 'Sécurité',
  refresh: 'Actualiser', updated: 'Mis à jour {t}', signout: 'Déconnexion', business_app: 'Mon app entreprise', theme: 'Thème', offline: 'Le panneau nécessite Internet.', forbidden: 'Ce compte n’est pas administrateur de la plateforme.', loading: 'Chargement…', retry: 'Réessayer', error: 'Impossible de charger les données.',
  needs_migration: 'La base de données n’a pas la dernière mise à jour. Exécutez la migration 20261202120000_admin_console.sql dans le SQL Editor de Supabase.',
  al_no_methods: 'Aucun numéro de paiement actif : les entreprises NE PEUVENT PAS payer.', al_no_methods_go: 'Configurer MonCash / NatCash',
  al_pending: '{n} paiement(s) en attente de vérification ({amount}).', al_pending_go: 'Vérifier',
  al_expiring: '{n} abonnement(s) expirent dans 7 jours.', al_trial_end: '{n} essai(s) se terminent dans 3 jours.', al_see: 'Voir la liste',
  k_rev_month: 'Revenus ce mois', k_rev_total: 'Revenus totaux', k_mrr: 'vs mois dernier', k_businesses: 'Entreprises inscrites', k_new: 'nouvelles ce mois',
  k_paid: 'Abonnements actifs', k_conv: 'conversion essai → payant', k_trial: 'En essai', k_trial_over: 'essais terminés sans paiement', k_active30: 'Actives (30 j)', k_active7: 'actives ces 7 derniers jours',
  k_pending: 'Paiements en attente', k_suspended: 'Suspendues', k_grace: 'en période de grâce', k_expired: 'expirées',
  k_clients: 'Participants', k_tikane: 'Ti Kanè', k_sabotay: 'Sabotay', k_tx: 'Transactions', k_tx_month: 'ce mois', k_volume: 'Argent collecté par les entreprises', k_volume_month: 'ce mois', k_fees: 'Frais gagnés par les entreprises',
  ch_revenue: 'Revenus d’abonnement par mois (HTG)', ch_signups: 'Nouvelles entreprises par mois', ch_tx: 'Transactions par mois', ch_days: 'Transactions par jour (30 derniers jours)', ch_active_days: 'Entreprises actives par jour',
  ch_plans: 'Répartition des forfaits', ch_table: 'Voir le tableau', ch_chart: 'Voir le graphique', ch_month: 'Mois', ch_day: 'Jour', ch_value: 'Valeur',
  top: 'Entreprises les plus actives (30 j)', top_empty: 'Pas encore d’activité.', health: 'Santé de la plateforme', funnel: 'Essai → Abonnement',
  p_pending: 'En attente', p_approved: 'Approuvés', p_rejected: 'Refusés', p_all: 'Tous', p_none: 'Aucun paiement dans cette liste.',
  p_business: 'Entreprise', p_plan: 'Forfait', p_amount: 'Montant', p_method: 'Moyen', p_ref: 'ID de transaction', p_phone: 'Téléphone émetteur', p_date: 'Date', p_status: 'Statut',
  p_proof: 'Preuve', p_open: 'Vérifier', p_approve: 'Approuver et activer le forfait', p_reject: 'Refuser', p_reason: 'Motif (visible par l’entreprise)', p_check: 'Vérifiez cet ID dans votre historique MonCash/NatCash avant d’approuver. L’approbation active le forfait automatiquement.',
  p_reviewed_by: 'Traité par {who} {when}', p_approved_ok: 'Paiement approuvé, forfait activé.', p_rejected_ok: 'Paiement refusé.', p_months: '{n} mois', p_export: 'Exporter CSV', p_proof_missing: 'Photo introuvable.',
  b_search: 'Rechercher nom, e-mail, téléphone…', b_all: 'Toutes', b_trial: 'En essai', b_trial_over: 'Essai terminé', b_paid: 'Payantes', b_expiring: 'Expirent bientôt', b_grace: 'Grâce', b_expired: 'Expirées', b_suspended: 'Suspendues',
  b_sort: 'Trier', s_new: 'Plus récentes', s_activity: 'Dernière activité', s_tx: 'Plus de transactions', s_expiry: 'Expiration', s_paid: 'Plus payé', s_name: 'Nom A→Z',
  b_name: 'Entreprise', b_owner: 'Propriétaire', b_status: 'Statut', b_plan: 'Forfait', b_until: 'Jusqu’au', b_people: 'Pers.', b_tx: 'Trans.', b_last: 'Dernière activité', b_paid_total: 'Payé', b_count: '{n} entreprises', b_more: 'Charger plus', b_none: 'Aucune entreprise ne correspond.', b_export: 'Exporter CSV', b_never: 'jamais',
  d_back: 'Toutes les entreprises', d_overview: 'Résumé', d_contact: 'Contact', d_created: 'Inscrite le', d_last_login: 'Dernière connexion', d_activity: 'Activité', d_volume: 'Argent collecté', d_fees: 'Frais gagnés', d_tx30: 'trans. ces 30 jours',
  d_sub: 'Abonnement', d_plan: 'Forfait', d_expires: 'Expire le', d_trial_end: 'Fin d’essai', d_quick: 'Ajout rapide', d_save_sub: 'Enregistrer l’abonnement', d_suspend: 'Suspendre cette entreprise', d_suspend_help: 'L’entreprise passe en lecture seule : plus aucune saisie possible.', d_unsuspend: 'Réactiver l’entreprise',
  d_message: 'Message à l’entreprise', d_message_help: 'Affiché en haut de son app jusqu’à ce que vous l’effaciez.', d_message_ph: 'Ex. : Votre abonnement se termine vendredi. Payez pour garder l’accès.', d_send: 'Publier le message', d_clear: 'Effacer',
  d_note: 'Note privée (visible par les admins seulement)', d_note_ph: 'Ex. : Rappeler lundi pour le paiement.', d_save_note: 'Enregistrer la note',
  d_payments: 'Historique des paiements', d_history: 'Historique des changements', d_no_payments: 'Aucun paiement.', d_no_history: 'Aucun changement.', d_email: 'Écrire', d_call: 'Appeler', d_whatsapp: 'WhatsApp',
  d_address: 'Adresse', d_system: 'système', d_confirm_suspend: 'Confirmer : suspendre {name} ?',
  pl_help: 'Les changements s’appliquent tout de suite à toutes les entreprises de ce forfait (prix pour les prochains paiements, limites du mois).', pl_name: 'Nom', pl_price: 'Prix par mois (HTG)', pl_tk: 'Ti Kanè par mois', pl_sb: 'Sabotay par mois',
  pl_offline: 'Fonctionne hors ligne', pl_links: 'Page client (liens participants)', pl_save: 'Enregistrer {name}', pl_count: '{n} entreprises sur ce forfait',
  st_announce: 'Annonce à tous les utilisateurs', st_announce_help: 'Ce message s’affiche en haut de l’app pour TOUTES les entreprises (maintenance, nouveautés, promotion…). Laissez vide pour le retirer.',
  st_level: 'Type', st_info: 'Information', st_warn: 'Avertissement', st_preview: 'Aperçu', st_trial: 'Durée de l’essai gratuit (jours)', st_trial_help: 'Pour les nouvelles entreprises inscrites à partir de maintenant.',
  st_signups: 'Inscriptions ouvertes', st_signups_help: 'Fermées : personne ne peut créer de nouvelle entreprise (les existantes continuent).',
  st_support: 'Contact support (affiché dans l’app et sur la page de paiement)', st_phone: 'Téléphone', st_whatsapp: 'WhatsApp (numéro)', st_email: 'E-mail', st_save: 'Enregistrer les réglages', st_last: 'Dernier changement : {when}',
  st_access: 'Accès', st_growth: 'Croissance',
  m_help: 'Numéros où les entreprises envoient l’abonnement. Un moyen doit être actif pour que le bouton de paiement fonctionne.', m_number: 'Numéro du compte', m_name: 'Nom sur le compte', m_instr: 'Instructions pour le payeur', m_instr_ph: 'Ex. : Indiquez le nom de votre entreprise dans la note. Vérification sous 24 h.',
  m_active: 'Actif (les entreprises peuvent payer avec)', m_save: 'Enregistrer', m_on: 'Actif', m_off: 'Inactif', m_need_number: 'Saisissez un numéro (8 chiffres min.) avant d’activer.',
  a_help: 'Un administrateur a tous les pouvoirs sur la plateforme. La personne doit déjà avoir un compte (inscrite dans l’app).', a_email: 'E-mail du compte', a_add: 'Ajouter un admin', a_remove: 'Retirer', a_you: 'vous', a_confirm: 'Retirer {email} des admins ?',
  j_help: 'Toutes les actions d’administration : forfaits, paiements, suspensions, réglages.', j_when: 'Quand', j_who: 'Qui', j_what: 'Quoi', j_target: 'Sur', j_more: 'Charger plus', j_none: 'Journal vide.',
  ja_plan: 'Forfait modifié', ja_suspend: 'Suspension', ja_unsuspend: 'Réactivation', ja_message: 'Message entreprise', ja_profile: 'Profil entreprise', ja_pay_new: 'Nouveau paiement', ja_pay_ok: 'Paiement approuvé', ja_pay_no: 'Paiement refusé',
  ja_admin_add: 'Admin ajouté', ja_admin_remove: 'Admin retiré', ja_settings: 'Réglages de l’app', ja_plan_cfg: 'Forfaits & prix', ja_method: 'Numéro de paiement', ja_other: 'Modification',
  saved: 'Enregistré.', cancel: 'Annuler', confirm: 'Confirmer', close: 'Fermer', days: 'jours', yes: 'Oui', no: 'Non'
};

const en: Record<K, string> = {
  menu: 'Menu', hi_m: 'Good morning', hi_a: 'Good afternoon', hi_e: 'Good evening', hero_sub: 'Here is what is happening on the platform today.', title: 'Control panel', subtitle: 'Biznis Nimerik Kapital · Admin',
  nav_dash: 'Dashboard', nav_pay: 'Payments', nav_biz: 'Businesses', nav_plans: 'Plans & pricing', nav_app: 'App settings', nav_methods: 'Payment numbers', nav_admins: 'Administrators', nav_journal: 'Journal',
  g_platform: 'Platform', g_config: 'Configuration', g_security: 'Security',
  refresh: 'Refresh', updated: 'Updated {t}', signout: 'Sign out', business_app: 'My business app', theme: 'Theme', offline: 'The panel needs an Internet connection.', forbidden: 'This account is not a platform administrator.', loading: 'Loading…', retry: 'Try again', error: 'Could not load the data.',
  needs_migration: 'The database is missing the latest update. Run migration 20261202120000_admin_console.sql in the Supabase SQL Editor.',
  al_no_methods: 'No payment number is active: businesses CANNOT pay right now.', al_no_methods_go: 'Set up MonCash / NatCash',
  al_pending: '{n} payment(s) waiting for review ({amount}).', al_pending_go: 'Review',
  al_expiring: '{n} subscription(s) expire within 7 days.', al_trial_end: '{n} trial(s) end within 3 days.', al_see: 'See the list',
  k_rev_month: 'Revenue this month', k_rev_total: 'Total revenue', k_mrr: 'vs last month', k_businesses: 'Registered businesses', k_new: 'new this month',
  k_paid: 'Active subscriptions', k_conv: 'trial → paid conversion', k_trial: 'On trial', k_trial_over: 'trials ended unpaid', k_active30: 'Active (30 d)', k_active7: 'active in the last 7 days',
  k_pending: 'Pending payments', k_suspended: 'Suspended', k_grace: 'in grace period', k_expired: 'expired',
  k_clients: 'Participants', k_tikane: 'Ti Kanè', k_sabotay: 'Sabotay', k_tx: 'Transactions', k_tx_month: 'this month', k_volume: 'Money collected by businesses', k_volume_month: 'this month', k_fees: 'Fees earned by businesses',
  ch_revenue: 'Subscription revenue per month (HTG)', ch_signups: 'New businesses per month', ch_tx: 'Transactions per month', ch_days: 'Transactions per day (last 30 days)', ch_active_days: 'Active businesses per day',
  ch_plans: 'Plan mix', ch_table: 'Show table', ch_chart: 'Show chart', ch_month: 'Month', ch_day: 'Day', ch_value: 'Value',
  top: 'Most active businesses (30 d)', top_empty: 'No activity yet.', health: 'Platform health', funnel: 'Trial → Subscription',
  p_pending: 'Pending', p_approved: 'Approved', p_rejected: 'Rejected', p_all: 'All', p_none: 'No payment in this list.',
  p_business: 'Business', p_plan: 'Plan', p_amount: 'Amount', p_method: 'Method', p_ref: 'Transaction ID', p_phone: 'Sender phone', p_date: 'Date', p_status: 'Status',
  p_proof: 'Proof', p_open: 'Review', p_approve: 'Approve and activate the plan', p_reject: 'Reject', p_reason: 'Reason (the business will see it)', p_check: 'Check this ID in your MonCash/NatCash history before approving. Approving activates the plan automatically.',
  p_reviewed_by: 'Handled by {who} {when}', p_approved_ok: 'Payment approved, plan activated.', p_rejected_ok: 'Payment rejected.', p_months: '{n} months', p_export: 'Export CSV', p_proof_missing: 'Photo not found.',
  b_search: 'Search name, e-mail, phone…', b_all: 'All', b_trial: 'On trial', b_trial_over: 'Trial over', b_paid: 'Paid', b_expiring: 'Expiring', b_grace: 'Grace', b_expired: 'Expired', b_suspended: 'Suspended',
  b_sort: 'Sort', s_new: 'Newest', s_activity: 'Last activity', s_tx: 'Most transactions', s_expiry: 'Expiry', s_paid: 'Most paid', s_name: 'Name A→Z',
  b_name: 'Business', b_owner: 'Owner', b_status: 'Status', b_plan: 'Plan', b_until: 'Until', b_people: 'People', b_tx: 'Tx', b_last: 'Last activity', b_paid_total: 'Paid', b_count: '{n} businesses', b_more: 'Load more', b_none: 'No business matches.', b_export: 'Export CSV', b_never: 'never',
  d_back: 'All businesses', d_overview: 'Overview', d_contact: 'Contact', d_created: 'Signed up', d_last_login: 'Last sign-in', d_activity: 'Activity', d_volume: 'Money collected', d_fees: 'Fees earned', d_tx30: 'tx in the last 30 days',
  d_sub: 'Subscription', d_plan: 'Plan', d_expires: 'Expires', d_trial_end: 'Trial ends', d_quick: 'Quick add', d_save_sub: 'Save subscription', d_suspend: 'Suspend this business', d_suspend_help: 'The business becomes read-only: no more data entry.', d_unsuspend: 'Reactivate the business',
  d_message: 'Message to the business', d_message_help: 'Shown at the top of their app until you clear it.', d_message_ph: 'E.g.: Your subscription ends Friday. Pay to keep access.', d_send: 'Publish message', d_clear: 'Clear',
  d_note: 'Private note (admins only)', d_note_ph: 'E.g.: Call Monday about the payment.', d_save_note: 'Save note',
  d_payments: 'Payment history', d_history: 'Change history', d_no_payments: 'No payments.', d_no_history: 'No changes.', d_email: 'E-mail', d_call: 'Call', d_whatsapp: 'WhatsApp',
  d_address: 'Address', d_system: 'system', d_confirm_suspend: 'Confirm: suspend {name}?',
  pl_help: 'Changes apply right away to every business on this plan (price for the next payments, monthly limits).', pl_name: 'Name', pl_price: 'Price per month (HTG)', pl_tk: 'Ti Kanè per month', pl_sb: 'Sabotay per month',
  pl_offline: 'Works offline', pl_links: 'Client page (participant links)', pl_save: 'Save {name}', pl_count: '{n} businesses on this plan',
  st_announce: 'Announcement to every user', st_announce_help: 'This message shows at the top of the app for ALL businesses (maintenance, new features, promotion…). Leave empty to remove it.',
  st_level: 'Type', st_info: 'Information', st_warn: 'Warning', st_preview: 'Preview', st_trial: 'Free trial length (days)', st_trial_help: 'For new businesses signing up from now on.',
  st_signups: 'New sign-ups open', st_signups_help: 'When closed, nobody can create a new business (existing ones keep working).',
  st_support: 'Support contact (shown in the app and on the payment page)', st_phone: 'Phone', st_whatsapp: 'WhatsApp (number)', st_email: 'E-mail', st_save: 'Save settings', st_last: 'Last change: {when}',
  st_access: 'Access', st_growth: 'Growth',
  m_help: 'Numbers where businesses send the subscription. One method must be active for the payment button to work.', m_number: 'Account number', m_name: 'Name on the account', m_instr: 'Instructions for payers', m_instr_ph: 'E.g.: Put your business name in the transfer note. We verify within 24 h.',
  m_active: 'Active (businesses can pay with it)', m_save: 'Save', m_on: 'Active', m_off: 'Inactive', m_need_number: 'Enter a number (at least 8 digits) before activating.',
  a_help: 'An administrator has full power over the platform. The person must already have an account (signed up in the app).', a_email: 'Account e-mail', a_add: 'Add admin', a_remove: 'Remove', a_you: 'you', a_confirm: 'Remove {email} as admin?',
  j_help: 'Every admin action: plans, payments, suspensions, settings.', j_when: 'When', j_who: 'Who', j_what: 'What', j_target: 'On', j_more: 'Load more', j_none: 'Journal is empty.',
  ja_plan: 'Plan changed', ja_suspend: 'Suspension', ja_unsuspend: 'Reactivation', ja_message: 'Business message', ja_profile: 'Business profile', ja_pay_new: 'New payment', ja_pay_ok: 'Payment approved', ja_pay_no: 'Payment rejected',
  ja_admin_add: 'Admin added', ja_admin_remove: 'Admin removed', ja_settings: 'App settings', ja_plan_cfg: 'Plans & pricing', ja_method: 'Payment number', ja_other: 'Change',
  saved: 'Saved.', cancel: 'Cancel', confirm: 'Confirm', close: 'Close', days: 'days', yes: 'Yes', no: 'No'
};

const dicts: Record<'ht' | 'fr' | 'en', Record<K, string>> = { ht, fr, en };
export type AKey = K;
export function a(k: K, vars?: Record<string, string | number>): string {
  let s = dicts[ui.lang][k] ?? ht[k];
  if (vars) for (const [x, y] of Object.entries(vars)) s = s.replace(`{${x}}`, String(y));
  return s;
}
