const messages: Record<string, string> = {
  "Inspection required.": "Inspection requise.",
  "), inspection required.": "), inspection requise.",
  uncertain: "incertain",
  "PostgreSQL PKI rotation only.": "Rotation PKI PostgreSQL uniquement.",
  ": ambiguous primary.": ": primaire ambigu.",
  "remaining voters": "votants restants",
  "remaining voter": "votant restant",
  "promoted etcd replacement": "remplacement etcd promu",
  "rolling etcd/PG configuration ": "configuration etcd/PG roulante ",
  "data members": "membres data",
  "etcd voters": "votants etcd",
  "Sentinel voters": "votants Sentinel",
  "Some ": "Certains ",
  "Active exposures (": "Expositions actives (",
  " container": " conteneur",
  " only.": " uniquement.",
  "Hello,": "Bonjour,",
  "SQL migration too large": "Migration SQL trop volumineuse",
  "SQL migration is empty": "Migration SQL vide",
  "Redis observation interrupted.": "Observation Redis interrompue.",
  "S3 storage: ": "Stockage S3 : ",
  "etcd or Sentinel voter": "votant etcd ou Sentinel",
  "etcd or Sentinel voters": "votants etcd ou Sentinel",
  "Maximum connections": "Connexions maximales",
  "Autovacuum workers": "Travailleurs autovacuum",
  "I/O concurrency": "Concurrence E/S",
  "Temp buffers": "Tampons temporaires",
  "Dynamic Hz": "Hz dynamique",
  "Maximum clients": "Clients maximaux",
  "Active rehashing": "Rehachage actif",
  "Resource missing.": "Ressource absente.",
  "Logs each new connection.": "Journalise chaque nouvelle connexion.",
  "Temporary files threshold (kB)": "Seuil fichiers temporaires (kB)",
  "Slowlog threshold (\u00b5s)": "Seuil slowlog (\u00b5s)",
  "Slowlog size": "Taille slowlog",
  "SMTP username": "utilisateur SMTP",
  "Bastion unavailable.": "Bastion indisponible.",
  "SSH connection unavailable.": "Connexion SSH indisponible.",
  "Cluster missing.": "Cluster absent.",
  "pgBackRest label missing.": "Label pgBackRest absent.",
  "pgBackRest backup missing.": "Sauvegarde pgBackRest absente.",
  "Redis context unavailable.": "Contexte Redis indisponible.",
  "Local RDB file missing.": "Fichier RDB local absent.",
  "Pending secret unavailable.": "Secret en attente indisponible.",
  "Provided ACL secret unavailable.": "Secret ACL fourni indisponible.",
  "Missing new superuser secret.": "Nouveau secret superuser absent.",
  "Missing new REST API secret.": "Nouveau secret REST API absent.",
  "Missing new health secret.": "Nouveau secret health absent.",
  "Missing new admin secret.": "Nouveau secret admin absent.",
  "Missing new sentinel secret.": "Nouveau secret sentinel absent.",
  "Missing new client secret.": "Nouveau secret client absent.",
  "Workspace: ": "Espace : ",
  "Resource: ": "Ressource : ",
  "Monitoring: ": "Supervision : ",
  "HTTP status ": "statut HTTP ",
  " bytes > threshold ": " octets > seuil ",
  "Maximum interval between two checkpoints.":
    "Intervalle maximal entre deux checkpoints.",
  "Interval between two autovacuum runs.":
    "Intervalle entre deux passages autovacuum.",
  "Maxmemory samples": "Échantillons maxmemory",
  "PKI step ": "Étape PKI ",
  "        {} # no custom setting": "        {} # aucun réglage personnalisé",
  " (same host ": " (même hôte ",
  " : keys may be evicted under memory pressure.":
    " : des clés peuvent être évincées sous pression mémoire.",
  " : physical distribution is not guaranteed.":
    " : la répartition physique n’est pas garantie.",
  " : restart impossible on a server (":
    " : redémarrage impossible sur un serveur (",
  " : staging impossible on a server (": " : stage impossible sur un serveur (",
  " ; state is not reported healthy.": " ; l’état n’est pas déclaré sain.",
  " failed (HTTP ": " a échoué (HTTP ",
  " failed. Check DNS, firewall, and LB.":
    " a échoué. Vérifiez DNS, firewall et LB.",
  " failed.": " a échoué.",
  " characters.": " caractères.",
  " pool connections, ": " connexions de pool, ",
  " contains forbidden control characters.":
    " contient des caractères de contrôle interdits.",
  " matches a project already managed by this workspace; automatic adoption is not performed.":
    " correspond à un projet déjà géré par ce workspace ; aucune adoption automatique.",
  " PostgreSQL cluster": " de cluster PostgreSQL",
  " access point": " de point d’accès",
  " direct and ": " directs et ",
  " must contain at least ": " doit contenir au moins ",
  " must be true or false.": " doit valoir true ou false.",
  " must be an integer.": " doit être un nombre entier.",
  " must be a valid URL.": " doit être une URL valide.",
  " must be a valid email address.": " doit être une adresse e-mail valide.",
  " for access point ": " du point d’accès ",
  " is already reserved on the replacement server.":
    " déjà réservé sur le remplaçant.",
  " exceeds ": " dépasse ",
  " is already referenced by the workspace; read-only, no changes allowed.":
    " est déjà référencé par le workspace ; lecture seule, aucune modification.",
  " is already reserved on this host.": " est déjà réservé sur cet hôte.",
  " is already reserved on one of the chain servers.":
    " est déjà réservé sur l’un des serveurs de la chaîne.",
  " is already reserved.": " est déjà réservé.",
  " is already in use.": " est déjà utilisé.",
  " is already listened on by this host.": " est déjà écouté sur cet hôte.",
  " is stale. Run a diagnostic on this server and retry the installation.":
    " est périmée. Lancez un diagnostic sur ce serveur puis relancez l’installation.",
  " etcd or Sentinel": " etcd ou Sentinel",
  " does not match the expected format.": " ne respecte pas le format attendu.",
  " no longer has a verified SSH connection.": " n’a plus d’accès SSH vérifié.",
  " is not declared by this template.": " n’est pas déclaré par ce modèle.",
  " is not running.": " n’est pas en cours d’exécution.",
  " is not ready: ": " n’est pas prêt : ",
  " have no failure domain: physical distribution is only partially guaranteed.":
    " n’ont pas de domaine de panne : la répartition physique n’est que partiellement garantie.",
  " observed": " observé",
  " share the same failure domain: risk of correlated failure.":
    " partagent un même domaine de panne : risque de panne corrélée.",
  " reserved connections exceed max_connections=":
    " réservées dépassent max_connections=",
  " on ": " sur ",
  " every ": " toutes les ",
  " uses an invalid template validation.":
    " utilise une validation de modèle invalide.",
  " to ": " vers ",
  " via the native Patroni API.": " via l’API Patroni native.",
  " via the Patroni API.": " via l’API Patroni.",
  '" must have an SSH address usable by the proxy.':
    " » doit disposer d’une adresse SSH utilisable par le proxy.",
  '" must be active and properly configured.':
    " » doit être actif et correctement configuré.",
  '">Open monitoring</a></p>': '">Ouvrir la supervision</a></p>',
  "# patroni.yml — managed sections preview (secrets masked)":
    "# patroni.yml — aperçu des sections gérées (secrets masqués)",
  "# redis.conf — preview (secrets masked)":
    "# redis.conf — aperçu (secrets masqués)",
  "# sentinel.conf — preview (secrets masked)":
    "# sentinel.conf — aperçu (secrets masqués)",
  ") before resetting or reseeding.":
    ") avant de réinitialiser ou de reseeder.",
  ") conflicts with ": ") entre en conflit avec ",
  ") is already reserved on ": ") est déjà réservé sur ",
  ") is already reserved.": ") est déjà réservé.",
  ") is already listened on by ": ") est déjà écouté sur ",
  ") was not found. Enter it again.":
    ") est introuvable. Saisissez-le à nouveau.",
  "). Stop it before retrying.": "). Arrêtez-le avant de relancer.",
  "). Choose different ports for each member.":
    "). Choisissez des ports différents pour chaque membre.",
  "). Migrate them to another access point or remove them before applying this plan.":
    "). Migrez-les vers un autre point d’accès ou retirez-les avant d’appliquer ce plan.",
  ", HTTP 200 expected every ": ", réponse 200 attendue toutes les ",
  ". Point them to another upstream or remove them before applying this plan.":
    ". Basculez-les vers un autre amont ou retirez-les avant d’appliquer ce plan.",
  ". Transfer ownership first.": ". Changez d’abord son propriétaire.",
  ". Free the port or choose another port.":
    ". Libérez le port ou choisissez un autre port.",
  ". Remove or move these resources before deleting it.":
    ". Retirez ou déplacez ces ressources avant de le supprimer.",
  ". Reduce defaultPoolSize/reservePoolSize or the number of replicas.":
    ". Réduisez defaultPoolSize/reservePoolSize ou le nombre de répliques.",
  '. Use "Reload configuration" after checking Patroni access.':
    ". Utilisez « Recharger la configuration » après avoir vérifié l’accès à Patroni.",
  '. Use "Restart a member" after applying to activate them.':
    ". Utilisez « Redémarrer un membre » après application pour les activer.",
  ". Check the server diagnostic and retry the installation.":
    ". Vérifiez le diagnostic du serveur puis relancez l’installation.",
  ". Check Patroni API access and retry the operation.":
    ". Vérifiez l’accès à l’API Patroni puis relancez l’opération.",
  "1 observed container is not running.":
    "1 conteneur observé n’est pas en cours d’exécution.",
  "</p><p><small>First observed: ": "</p><p><small>Première observation : ",
  '</strong>.</p><p>If you receive this message, email alert configuration is working.</p><p><a href="':
    '</strong>.</p><p>Si vous recevez ce message, la configuration des alertes par e-mail fonctionne.</p><p><a href="',
  "<br/><strong>Severity:</strong> ": "<br/><strong>Gravité :</strong> ",
  "<br/><strong>Rule:</strong> ": "<br/><strong>Règle :</strong> ",
  "<br/>Last observed: ": "<br/>Dernière observation : ",
  "<p>Hello,</p><p>This is a test email sent by Pontria for workspace <strong>":
    "<p>Bonjour,</p><p>Ceci est un e-mail de test envoyé par Pontria pour l’espace <strong>",
  "Patroni API unreachable during restart.":
    "API Patroni injoignable pendant le redémarrage.",
  "Patroni API unreachable during switchover.":
    "API Patroni injoignable pendant le switchover.",
  "SSH access disabled for ": "Accès SSH désactivé pour ",
  "SSH access disabled.": "Accès SSH désactivé.",
  "SSH access not verified or disabled.": "Accès SSH non vérifié ou désactivé.",
  "Private access restricted to administration. The node role may change.":
    "Accès privé réservé à l’administration. Le rôle du nœud peut changer.",
  "Redis action not found for inspection.":
    "Action Redis introuvable pour inspection.",
  "Cluster action not found for inspection.":
    "Action cluster introuvable pour inspection.",
  "Redis cluster action not supported.":
    "Action de cluster Redis non prise en charge.",
  "Cluster action not supported.": "Action de cluster non prise en charge.",
  "Remote action not found for inspection.":
    "Action distante introuvable pour l’inspection.",
  "Action interrupted by worker shutdown.":
    "Action interrompue par l’arrêt du worker.",
  "Invalid typed action.": "Action typée invalide.",
  "Enables active memory defragmentation.":
    "Active la défragmentation mémoire active.",
  "Enables automatic table cleanup.":
    "Active le nettoyage automatique des tables.",
  "Enables progressive rehashing of hash tables.":
    "Active le rehachage progressif des tables de hachage.",
  "Enables function call statistics.":
    "Active les statistiques d’appel des fonctions.",
  "Automatically adjusts background task frequency.":
    "Adapte automatiquement la fréquence des tâches de fond.",
  "Invalid upstream address": "Adresse d’amont invalide",
  "Invalid sender address.": "Adresse d’expéditeur invalide.",
  "Missing sender address.": "Adresse d’expéditeur manquante.",
  "Invalid recipient email address.": "Adresse e-mail destinataire invalide.",
  "Invalid email address.": "Adresse e-mail invalide.",
  "Add the new member first and verify catch-up before removing the old one.":
    "Ajoutez d’abord le nouveau membre et vérifiez le catch-up avant de retirer l’ancien.",
  "External upstream: primary discovery and failover rely on the declared endpoint.":
    "Amont externe : la découverte du primaire et la bascule reposent sur l’endpoint déclaré.",
  "Old etcd voter still present after removal.":
    "Ancien votant etcd toujours présent après retrait.",
  "Cancels queries waiting for a lock beyond this duration.":
    "Annule les requêtes attendant un verrou au-delà de cette durée.",
  "Cancels queries exceeding this duration (0 disables).":
    "Annule les requêtes dépassant cette durée (0 désactive).",
  "Missing admin approval for purge.":
    "Approbation admin manquante pour la purge.",
  "After removal, applications must use another connection address.":
    "Après le retrait, les applications devront utiliser une autre adresse de connexion.",
  "Stop pnpm dev first (pid ": "Arrêtez d’abord pnpm dev (pid ",
  "Redis configuration artifact missing.":
    "Artefact de configuration Redis absent.",
  "Cluster configuration artifact missing.":
    "Artefact de configuration du cluster absent.",
  "Configuration artifact not found.": "Artefact de configuration introuvable.",
  "Backup artifact tampered.": "Artefact de sauvegarde altéré.",
  "Backup artifact not found.": "Artefact de sauvegarde introuvable.",
  "Invalid backup artifact.": "Artefact de sauvegarde invalide.",
  "Backup artifact purged by retention.":
    "Artefact de sauvegarde purgé par la rétention.",
  "At least one field must be changed.": "Au moins un champ doit être modifié.",
  "No reachable Sentinel": "Aucun Sentinel joignable",
  "No PgBouncer upstream usable for at least one selected server.":
    "Aucun amont PgBouncer utilisable pour au moins un serveur sélectionné.",
  "No recipient configured.": "Aucun destinataire configuré.",
  "No alert recipient configured.": "Aucun destinataire d’alerte configuré.",
  "No failure domain is set for ":
    "Aucun domaine de panne n’est renseigné pour les ",
  "No single primary identified to apply the PostgreSQL configuration.":
    "Aucun primaire unique n’est identifié pour appliquer la configuration PostgreSQL.",
  "No single primary observed.": "Aucun primary unique observé.",
  "No healthy etcd voter reachable for the membership API.":
    "Aucun votant etcd sain joignable pour l’API membership.",
  "No SSH connection configured.": "Aucune connexion SSH n’est configurée.",
  "No provider mutation by default; feature flag required.":
    "Aucune mutation provider par défaut ; feature flag requis.",
  "No forced promotion: a failed switchover lets Patroni apply its native policy.":
    "Aucune promotion forcée : un échec de switchover laisse Patroni appliquer sa politique native.",
  "No pending rotation to apply.": "Aucune rotation en attente à appliquer.",
  "No replica ready for access point ":
    "Aucune réplique prête pour le point d’accès ",
  "No recent verified backup for ": "Aucune sauvegarde vérifiée récente pour ",
  "Allow the load balancer to reach ": "Autoriser le répartiteur vers ",
  "Allow approved client ranges to reach ":
    "Autoriser les plages clientes approuvées vers ",
  "Planned switchover from ": "Bascule planifiée de ",
  "Development database reset and seeded.":
    "Base de développement réinitialisée et seedée.",
  "Duplicate database or role": "Base ou rôle dupliqué",
  "Owner database missing from the cluster's initial credentials.":
    "Base propriétaire absente des identifiants initiaux du cluster.",
  "Insufficient connection budget: ": "Budget de connexions insuffisant : ",
  "CIDR overlaps network ": "CIDR chevauchant le réseau ",
  "Estimated system cache": "Cache système estimé",
  "Redis RDB capture failed (": "Capture RDB Redis impossible (",
  "Redis RDB capture failed.": "Capture RDB Redis impossible.",
  "Logged statement categories.": "Catégories de requêtes journalisées.",
  "This Redis master set name is already used by a cluster.":
    "Ce nom de master set Redis est déjà utilisé par un cluster.",
  "This plan has already been applied.": "Ce plan a déjà été appliqué.",
  "This port is already reserved on this host.":
    "Ce port est déjà réservé sur cet hôte.",
  "This role still owns database ": "Ce rôle possède encore la base ",
  "This server still hosts ": "Ce serveur héberge encore ",
  "This server is a bastion for another server. Update that access first.":
    "Ce serveur sert de bastion à un autre serveur. Modifiez d’abord cet accès.",
  "This access point type cannot use another access point as upstream.":
    "Ce type de point d’accès ne peut pas utiliser un autre point d’accès comme amont.",
  "This access point type uses cluster addresses and does not support proxy placement or settings.":
    "Ce type de point d’accès utilise les adresses du cluster et ne prend pas en charge le placement ou les réglages d’un proxy.",
  "This proxy type requires a PostgreSQL cluster.":
    "Ce type de proxy nécessite un cluster PostgreSQL.",
  "This is a test email sent by Pontria for workspace ":
    "Ceci est un e-mail de test envoyé par Pontria pour l’espace ",
  "Missing node certificate": "Certificat de nœud absent",
  "Missing etcd node certificate.": "Certificat de nœud etcd absent.",
  "Missing existing certificate: full PKI rotation required outside standard rotation.":
    "Certificat existant manquant : rotation PKI complète requise hors rotation standard.",
  "This artifact resides in a different S3 repository than the active one. Restore the previous storage configuration to restore it.":
    "Cet artefact réside dans un dépôt S3 différent du dépôt actif. Rétablissez l’ancienne configuration de stockage pour le restaurer.",
  "This backup resides in a different S3 repository than the active one. Restore the previous storage configuration to restore it.":
    "Cette sauvegarde réside dans un dépôt S3 différent du dépôt actif. Rétablissez l’ancienne configuration de stockage pour la restaurer.",
  "Inconsistent RDB checksum.": "Checksum RDB incohérent.",
  "Inconsistent backup checksum.": "Checksum de sauvegarde incohérent.",
  "Invalid health path": "Chemin de santé invalide",
  "Target missing from plan.": "Cible absente du plan.",
  "Statistics target": "Cible de statistiques",
  "Checkpoint completion target": "Cible d’achèvement checkpoint",
  "Mixed PostgreSQL and Redis targets":
    "Cibles PostgreSQL et Redis hétérogènes",
  "Duplicate Redis rotation targets.": "Cibles de rotation Redis en double.",
  "Notification event classes (e.g. Ex, KEA).":
    "Classes d’événements notifications (ex. Ex, KEA).",
  "Cloudflare rejected the request (": "Cloudflare a refusé la requête (",
  "PostgreSQL cluster unhealthy after internal rotation.":
    "Cluster PostgreSQL non sain après rotation interne.",
  "PostgreSQL cluster unhealthy before internal rotation.":
    "Cluster PostgreSQL non sain avant rotation interne.",
  "Redis cluster unhealthy before internal rotation.":
    "Cluster Redis non sain avant rotation interne.",
  "Backup cluster missing for Redis restore.":
    "Cluster de sauvegarde absent pour la restauration Redis.",
  "Backup cluster missing for restore.":
    "Cluster de sauvegarde absent pour la restauration.",
  "Backup cluster missing.": "Cluster de sauvegarde absent.",
  "Cluster not found for this task.": "Cluster introuvable pour cette tâche.",
  "Cluster unhealthy after PKI rotation step (":
    "Cluster non sain après étape de rotation PKI (",
  "Cluster removed.": "Cluster retiré.",
  "Saved Resend API key not found.": "Clé API Resend enregistrée introuvable.",
  "Saved Resend API key is empty.": "Clé API Resend enregistrée vide.",
  "Unreadable Resend API key.": "Clé API Resend illisible.",
  "Missing Resend API key.": "Clé API Resend manquante.",
  "CA key missing from PKI secret; run PKI rotation first.":
    "Clé CA absente du secret PKI ; exécuter d’abord la rotation PKI.",
  "CA key missing from PKI secret; PKI rotation/renewal required.":
    "Clé CA absente du secret PKI ; rotation/renouvellement PKI requis.",
  "SSH key unavailable.": "Clé SSH indisponible.",
  "Bastion key unavailable.": "Clé du bastion indisponible.",
  "Duplicate environment key": "Clé d’environnement dupliquée",
  "Host key not verified for ": "Clé d’hôte non vérifiée pour ",
  "Invalid Ed25519 host key": "Clé hôte Ed25519 invalide",
  "Unreadable backup S3 secret key.": "Clé secrète S3 de sauvegarde illisible.",
  "Backup S3 secret key not found.":
    "Clé secrète S3 de sauvegarde introuvable.",
  "Backup S3 secret key is empty.": "Clé secrète S3 de sauvegarde vide.",
  "Forbidden psql commands or characters":
    "Commandes psql ou caractères interdits",
  "SQL comments are not allowed": "Commentaires SQL non autorisés",
  "Compresses full page images in the WAL.":
    "Compression des images complètes de pages dans le WAL.",
  "S3 configuration missing for this backup. Configure it in Settings.":
    "Configuration S3 absente pour cette sauvegarde. Renseignez-la dans Réglages.",
  "S3 configuration missing to restore this S3 backup.":
    "Configuration S3 absente pour restaurer cette sauvegarde S3.",
  "Backup S3 configuration missing to read this artifact.":
    "Configuration S3 de sauvegarde absente pour lire cet artefact.",
  "Incomplete backup S3 configuration.":
    "Configuration S3 de sauvegarde incomplète.",
  "Invalid backup S3 configuration: ":
    "Configuration S3 de sauvegarde invalide : ",
  "Invalid backup S3 configuration.":
    "Configuration S3 de sauvegarde invalide.",
  "Incomplete SMTP configuration.": "Configuration SMTP incomplète.",
  "Invalid configuration": "Configuration invalide",
  "Point the load balancer, Cloudflare LB, or floating IP to the listed proxies, never to the data servers.":
    "Configurez le répartiteur, le LB Cloudflare ou l’IP flottante vers les proxys listés, jamais vers les serveurs de données.",
  "Incorrect cluster typed confirmation.":
    "Confirmation typée du cluster incorrecte.",
  "Incorrect deployment typed confirmation.":
    "Confirmation typée du déploiement incorrecte.",
  "Incorrect typed confirmation.": "Confirmation typée incorrecte.",
  "Confirm the host key out of band.": "Confirmez la clé d’hôte hors bande.",
  "Confirm L2/ARP support or the provider API. Keep the status unverified until the client test succeeds.":
    "Confirmez le support L2/ARP ou l’API de l’hébergeur. Gardez le statut non vérifié tant que le test client n’a pas réussi.",
  "SMTP connection closed by the server.":
    "Connexion SMTP fermée par le serveur.",
  "Connection and diagnostics": "Connexion et diagnostics",
  "Keep the access point authority and verify the name presented by the proxy.":
    "Conservez l’autorité du point d’accès et vérifiez le nom présenté par le proxy.",
  "Cluster PKI context unavailable.": "Contexte PKI du cluster indisponible.",
  "Cluster PostgreSQL context unavailable.":
    "Contexte PostgreSQL du cluster indisponible.",
  "Final PostgreSQL context unavailable after PKI.":
    "Contexte PostgreSQL final indisponible après PKI.",
  "Cluster PostgreSQL/PKI context unavailable.":
    "Contexte PostgreSQL/PKI du cluster indisponible.",
  "Cluster Redis context unavailable.":
    "Contexte Redis du cluster indisponible.",
  "Final Redis context unavailable after PKI.":
    "Contexte Redis final indisponible après PKI.",
  "Final Redis context unavailable after startup.":
    "Contexte Redis final indisponible après démarrage.",
  "Cluster Redis/PKI context unavailable.":
    "Contexte Redis/PKI du cluster indisponible.",
  "Cluster context unavailable.": "Contexte du cluster indisponible.",
  "Check integrity, application data, and access before any attach operation in a separate plan.":
    "Contrôler l’intégrité, les données applicatives et les accès avant tout rattachement par un plan distinct.",
  "Copy panel public key": "Copier clé publique du panneau",
  "Random page cost": "Coût page aléatoire",
  "Planner cost of a random page read.":
    "Coût planner d’une lecture de page aléatoire.",
  "Create an isolated destination with new volumes; never restore onto active primary volumes.":
    "Créer une destination isolée avec volumes neufs ; ne jamais restaurer sur les volumes primaires actifs.",
  "Create the Cloudflare LB with this hostname, register the listed proxies, then enable health checks.":
    "Créez le LB Cloudflare avec ce nom d’hôte, enregistrez les proxys listés, puis activez les contrôles de santé.",
  "Create a second access point to migrate a deployed service's ports.":
    "Créez un second point d’accès pour migrer les ports d’un service déployé.",
  "Purge request expired; create a new request.":
    "Demande de purge expirée ; recréez une demande.",
  "Purge request not approved or already finalized.":
    "Demande de purge non approuvée ou déjà finalisée.",
  "Latest RDB snapshot; no Redis PITR.":
    "Dernier snapshot RDB ; pas de PITR Redis.",
  "Last observed: ": "Dernière observation : ",
  "Last backup failed for ": "Dernière sauvegarde en échec pour ",
  "Last backup failed.": "Dernière sauvegarde en échec.",
  "Late pg-prod backup": "Dernière sauvegarde pg-prod ancienne",
  "Active dependencies use the access point.":
    "Des dépendances actives utilisent le point d’accès.",
  "Exposures use this access point. Migrate or remove them before applying the plan.":
    "Des expositions utilisent ce point d’accès. Migrez-les ou retirez-les avant d’appliquer le plan.",
  "Active access points still depend on this cluster.":
    "Des points d’accès actifs dépendent encore de ce cluster.",
  "Proxies share a failure domain.":
    "Des proxys partagent un domaine de panne.",
  "Resources already match projects managed by this workspace: adoption is not offered.":
    "Des ressources correspondent déjà à des projets gérés par cet espace : aucune adoption n’est proposée.",
  "Invalid backup destination.": "Destination de sauvegarde invalide.",
  "Docker Compose is missing from the host.":
    "Docker Compose est absent de l’hôte.",
  "Docker Compose is missing or unavailable.":
    "Docker Compose est absent ou indisponible.",
  "Docker Compose could not start the containers on the server. Check that required images are present, ports are free, and configuration is valid, then retry installation.":
    "Docker Compose n’a pas pu démarrer les conteneurs sur le serveur. Vérifiez que les images requises sont présentes, que les ports sont libres et que la configuration est valide, puis relancez l’installation.",
  "Docker Compose could not start the Redis services on the server. Check images, ports, and configuration, then retry installation.":
    "Docker Compose n’a pas pu démarrer les services Redis sur le serveur. Vérifiez les images, les ports et la configuration, puis relancez l’installation.",
  "Docker Compose is not available": "Docker Compose n’est pas disponible",
  "Docker Engine is missing from the host.":
    "Docker Engine est absent de l’hôte.",
  "Docker Engine is missing": "Docker Engine est absent",
  "Docker Engine is unreachable": "Docker Engine est inaccessible",
  "Docker Engine and Compose must be available on the host.":
    "Docker Engine et Compose doivent être disponibles sur l’hôte.",
  "Docker Engine and Compose must be available.":
    "Docker Engine et Compose doivent être disponibles.",
  "Docker Engine and Compose are not available":
    "Docker Engine et Compose ne sont pas disponibles",
  "Docker could not apply the cluster configuration on the server.":
    "Docker n’a pas pu appliquer la configuration du cluster sur le serveur.",
  "Docker can bypass UFW/iptables: check effective nftables/DOCKER-USER rules and test from an external client.":
    "Docker peut contourner UFW/iptables : contrôler les règles effectives nftables/DOCKER-USER et tester depuis un client externe.",
  "Data         ": "Données      ",
  "Unhealthy Redis data: Sentinel replacement refused.":
    "Données Redis non saines : remplacement Sentinel refusé.",
  "Leader lock TTL kept in etcd.":
    "Durée de vie du verrou de leader conservé dans etcd.",
  "Minimum command duration to record in the slowlog (-1 disables).":
    "Durée minimale d’une commande pour être enregistrée dans le slowlog (-1 désactive).",
  "Minimum operation duration to record by the latency monitor.":
    "Durée minimale d’une opération pour être enregistrée par le moniteur de latence.",
  "Minimum statement duration to log (-1 disables).":
    "Durée minimale d’une requête pour être journalisée (-1 désactive).",
  "No-response duration before a master or replica is declared offline.":
    "Durée sans réponse avant qu’un maître ou réplica soit déclaré hors ligne.",
  "Active defragmentation": "Défragmentation active",
  "SMTP timeout exceeded.": "Délai SMTP dépassé.",
  "Autovacuum delay": "Délai autovacuum",
  "Delay before retrying a failed DCS operation.":
    "Délai avant de réessayer une opération DCS en échec.",
  "Failover delay (ms)": "Délai de bascule (ms)",
  "SMTP connection timeout exceeded.": "Délai de connexion SMTP dépassé.",
  "Failure declaration delay (ms)": "Délai de déclaration de panne (ms)",
  "Retry delay (s)": "Délai de reprise (s)",
  "Timeout waiting for ": "Délai dépassé en attendant ",
  "Client idle timeout (s)": "Délai d’inactivité client (s)",
  "Delay between checkpoints": "Délai entre checkpoints",
  "Statement timeout": "Délai maximal de requête",
  "Lock timeout": "Délai maximal de verrou",
  "Idle transaction timeout": "Délai transaction inactive",
  "Start with: pnpm dev": "Démarrer avec : pnpm dev",
  "Deploy ": "Déployer ",
  "Deploy pgAdmin 4": "Déployer pgAdmin 4",
  "Deploy the upstream HAProxy first with a TLS passthrough port for PgBouncer.":
    "Déployez d’abord le HAProxy amont avec un port TLS passthrough pour PgBouncer.",
  "Redis effect missing but attempts exhausted.":
    "Effet Redis absent mais tentatives épuisées.",
  "Effect observed absent, but attempt limit reached.":
    "Effet absent constaté, mais le nombre de tentatives est atteint.",
  "Cluster effect missing but attempts exhausted.":
    "Effet cluster absent mais tentatives épuisées.",
  "SSH fingerprint not verified.": "Empreinte SSH non vérifiée.",
  "Invalid Redis RDB header.": "En-tête RDB Redis invalide.",
  "Development environment ready.": "Environnement de développement prêt.",
  "Unable to send email.": "Envoi de l’e-mail impossible.",
  "Unable to send: ": "Envoi impossible : ",
  "Restore error.": "Erreur de restauration.",
  "Backup error.": "Erreur de sauvegarde.",
  "Worker internal error. Inspection required.":
    "Erreur interne du worker. Inspection requise.",
  "Low disk space on ": "Espace disque faible sur ",
  "Estimated memory available for the system disk cache.":
    "Estimation mémoire disponible pour le cache disque du système.",
  "Exposure not found": "Exposure introuvable",
  "PostgreSQL SQL execution refused or uncertain.":
    "Exécution SQL PostgreSQL refusée ou incertaine.",
  "ANALYZE threshold factor": "Facteur de seuil ANALYZE",
  "VACUUM threshold factor": "Facteur de seuil VACUUM",
  "Sentinel failover refused: insufficient quorum or eligible replica.":
    "Failover Sentinel refusé : quorum ou réplica éligible insuffisant.",
  "Failover refused by Sentinel.": "Failover refusé par Sentinel.",
  "Total window allowed to complete a failover.":
    "Fenêtre totale accordée pour terminer un failover.",
  "Closes inactive client connections (0 disables).":
    "Ferme les connexions clients inactives (0 désactive).",
  "Closes sessions blocked in an open transaction.":
    "Ferme les sessions bloquées dans une transaction ouverte.",
  "Provider not found": "Fournisseur introuvable",
  "Fraction of the table triggering automatic ANALYZE.":
    "Fraction de la table déclenchant un ANALYZE automatique.",
  "Fraction of the table triggering automatic VACUUM.":
    "Fraction de la table déclenchant un VACUUM automatique.",
  "Fraction of the checkpoint interval dedicated to writing.":
    "Fraction de l’intervalle de checkpoint consacrée à l’écriture.",
  "Background task frequency (Hz)": "Fréquence de tâches de fond (Hz)",
  "Frequency at which Patroni evaluates cluster state.":
    "Fréquence d’évaluation de l’état du cluster par Patroni.",
  "Invalid time zone.": "Fuseau horaire invalide.",
  "Severity: ": "Gravité : ",
  "Worker heartbeat missing or stale.": "Heartbeat worker absent ou périmé.",
  "Docker host": "Hôte Docker",
  "Isolated host": "Hôte isolé",
  "Floating IP: Pontria does not move the address. Validate L2/ARP support or the provider API before use.":
    "IP flottante : Pontria ne déplace pas l’adresse. Validez le support L2/ARP ou l’API de l’hébergeur avant usage.",
  "Floating IP: the network must allow address movement (L2/ARP/NDP) or the provider API. The exposure remains unverified until a client connects successfully.":
    "IP flottante : le réseau doit permettre le déplacement de l’adresse (L2/ARP/NDP) ou l’API de l’hébergeur. L’exposition reste non vérifiée tant qu’un client n’a pas réussi à se connecter.",
  "Invalid Cloudflare identifier": "Identifiant Cloudflare invalide",
  "Invalid SQL identifier": "Identifiant SQL invalide",
  "Invalid historical backup key identifier.":
    "Identifiant de clé de sauvegarde historique invalide.",
  "Invalid backup key identifier.":
    "Identifiant de clé de sauvegarde invalide.",
  "Invalid identifier.": "Identifiant invalide.",
  "Reserved identifier": "Identifiant réservé",
  "Reserved identifier.": "Identifiant réservé.",
  "Replacement server PKI identity not found.":
    "Identité PKI du serveur de remplacement introuvable.",
  "Unable to prepare the access service TLS configuration.":
    "Impossible de préparer la configuration TLS du service d’accès.",
  "Cannot replace a voter in a removed cluster.":
    "Impossible de remplacer un votant d’un cluster retiré.",
  "Enter a valid PostgreSQL duration (e.g. 5min, 500ms).":
    "Indiquez une durée PostgreSQL valide (ex. 5min, 500ms).",
  "Enter a valid PostgreSQL size (e.g. 128MB, 4GB).":
    "Indiquez une taille PostgreSQL valide (ex. 128MB, 4GB).",
  "Unable to initialize the new backup key (":
    "Initialisation de la nouvelle clé de sauvegarde impossible (",
  "Unable to initialize the pgBackRest repository.":
    "Initialisation du dépôt pgBackRest impossible.",
  "Redis inspection failed.": "Inspection Redis impossible.",
  "Cluster inspection failed.": "Inspection cluster impossible.",
  "Inspection failed (": "Inspection impossible (",
  "Inconsistent purge volume snapshot.":
    "Instantané des volumes de purge incohérent.",
  "Forbidden SQL statement in a migration":
    "Instruction SQL non autorisée dans une migration",
  "Loop interval (s)": "Intervalle de boucle (s)",
  "TCP keepalive probe interval.": "Intervalle des sondes TCP keepalive.",
  "Volume inventory too large for deletion.":
    "Inventaire de volumes trop volumineux pour une suppression.",
  "Demo dataset created.": "Jeu de démonstration créé.",
  "Demo dataset already present, nothing written.":
    "Jeu de démonstration déjà présent, aucune écriture.",
  "Statement logging": "Journalisation des requêtes",
  "Logs session termination.": "Journalise la fin des sessions.",
  "Logs long lock waits.": "Journalise les attentes de verrou prolongées.",
  "Logs checkpoints and restart points.":
    "Journalise les checkpoints et points de redémarrage.",
  "Log lock waits": "Journaliser les attentes de verrou",
  "Log checkpoints": "Journaliser les checkpoints",
  "Log connections": "Journaliser les connexions",
  "Log disconnections": "Journaliser les déconnexions",
  "The primary index must reference a member.":
    "L'indice de primary doit référencer un membre.",
  "Cloudflare LB: Pontria registers the hostname. Configure origins and health checks in Cloudflare.":
    "LB Cloudflare : Pontria enregistre le nom d’hôte. Configurez les origines et les contrôles de santé dans Cloudflare.",
  "Cloudflare LB: configure the load balancer, proxies, and health checks in Cloudflare. Connection pools may delay failover.":
    "LB Cloudflare : configurez le load balancer, les proxys et les contrôles de santé dans Cloudflare. Les pools de connexions peuvent retarder une bascule.",
  "PITR target cannot be in the future.":
    "La cible PITR ne peut pas être dans le futur.",
  "PITR target precedes the end of the selected backup.":
    "La cible PITR précède la fin de la sauvegarde sélectionnée.",
  "The target is the current primary: Patroni may trigger a switchover.":
    "La cible est le primary actuel : Patroni peut déclencher une bascule.",
  "The SSH host key changed on the server.":
    "La clé d’hôte SSH a changé sur le serveur.",
  "The SSH host key is not verified on the server.":
    "La clé d’hôte SSH n’est pas vérifiée sur le serveur.",
  "The master key and SSH keys are backed up separately; a missing key makes the artifact unreadable.":
    "La clé maître et les clés SSH sont sauvegardées séparément ; une clé absente rend l’artefact illisible.",
  "The cluster Docker Compose configuration is invalid on the server.":
    "La configuration Docker Compose du cluster est invalide sur le serveur.",
  "Configuration was saved, but reload failed on ":
    "La configuration a été enregistrée, mais le rechargement a échoué sur ",
  "Patroni dynamic configuration could not be read on the primary.":
    "La configuration dynamique Patroni n’a pas pu être lue sur le primaire.",
  "The latest SSH observation did not complete.":
    "La dernière observation SSH n’a pas abouti.",
  "The generation changed during apply.":
    "La génération a changé pendant l’application.",
  "Failed to generate the cluster TLS certificates.":
    "La génération des certificats TLS du cluster a échoué.",
  "The service generation changed.": "La génération du service a changé.",
  "Pairwise latency is not measured by the worker yet.":
    "La latence pairwise n’est pas encore mesurée par le worker.",
  "The new configuration failed. The previous revision was restored.":
    "La nouvelle configuration a échoué. La révision précédente a été rétablie.",
  "Purge requires an already removed cluster.":
    "La purge exige un cluster déjà retiré.",
  "Purge requires an already removed deployment.":
    "La purge exige un déploiement déjà retiré.",
  "Redis replication is asynchronous: acknowledged writes may be lost during failover; no RPO 0 guarantee is made.":
    "La réplication Redis est asynchrone : des écrits confirmés peuvent être perdus lors d’un failover ; aucune garantie RPO 0 n’est promise.",
  "The service port reservation is missing.":
    "La réservation de port du service est absente.",
  "The verified backup linked to the purge was not found.":
    "La sauvegarde vérifiée liée à la purge est introuvable.",
  "Native HAProxy validation rejected the configuration or the image is unavailable.":
    "La validation native HAProxy a refusé la configuration ou l’image est indisponible.",
  "Native PgBouncer validation rejected the configuration or the image is unavailable.":
    "La validation native PgBouncer a refusé la configuration ou l’image est indisponible.",
  "Variable ": "La variable ",
  "Remote verification of the access service failed.":
    "La vérification distante du service d’accès a échoué.",
  "The upstream HAProxy is not active yet.":
    "Le HAProxy amont n’est pas encore actif.",
  "The upstream HAProxy exposes no active PgBouncer passthrough port. Recreate it with a dedicated upstream port.":
    "Le HAProxy amont n’expose aucun port PgBouncer passthrough actif. Recréez-le avec un port amont dédié.",
  "Timestamped PITR applies to PostgreSQL only; Redis does not promise PITR.":
    "Le PITR horodaté ne s’applique qu’à PostgreSQL ; Redis ne promet pas de PITR.",
  "Bastion is required only for the via-bastion route.":
    "Le bastion est requis uniquement pour le trajet via bastion.",
  "The S3 CA certificate must be a valid PEM certificate.":
    "Le certificat CA S3 doit être un certificat PEM valide.",
  "Membership changes for etcd/Sentinel are not performed by this plan; a separate native reconfiguration procedure is required.":
    "Le changement de membership etcd/Sentinel n’est pas exécuté par ce plan ; une procédure de reconfiguration native séparée est requise.",
  "Redis placement changes require a dedicated Sentinel procedure; use a new cluster or a runbook.":
    "Le changement de placement Redis exige une procédure Sentinel dédiée ; utilisez un nouveau cluster ou un runbook.",
  "The PostgreSQL cluster must keep at least three data members.":
    "Le cluster PostgreSQL doit conserver au moins trois membres data.",
  "The Redis cluster did not reach the expected state.":
    "Le cluster Redis n’atteint pas l’état attendu.",
  "The upstream cluster changed.": "Le cluster amont a changé.",
  "The cluster did not reach the expected state within the time limit. Check node status and etcd quorum, then retry the operation.":
    "Le cluster n’atteint pas l’état attendu dans le délai imparti. Vérifiez l’état des nœuds et le quorum etcd, puis relancez l’opération.",
  'Cluster "': "Le cluster « ",
  "The SSH account lacks the required permissions on the server.":
    "Le compte SSH n’a pas les permissions nécessaires sur le serveur.",
  "Container ": "Le conteneur ",
  "The Docker daemon is unreachable from the dedicated account.":
    "Le démon Docker est inaccessible depuis le compte dédié.",
  "The target member is a replica; check lag before the operation.":
    "Le membre cible est un réplica ; vérifier le lag avant l’opération.",
  "The primary member was not found to apply the PostgreSQL configuration.":
    "Le membre primaire est introuvable pour appliquer la configuration PostgreSQL.",
  "The `required` watchdog mode is not certified on these hosts; use auto/off in this version.":
    "Le mode watchdog required n’est pas certifié sur ces hôtes ; utilisez auto/off dans cette version.",
  "The template produces an invalid deployment configuration. Check variables and name.":
    "Le modèle produit une configuration de déploiement invalide. Vérifiez les variables et le nom.",
  "The current password is required.": "Le mot de passe actuel est requis.",
  "The current password is too long.": "Le mot de passe actuel est trop long.",
  "The name ": "Le nom ",
  "Full name is required.": "Le nom complet est requis.",
  "Full name is too long.": "Le nom complet est trop long.",
  "The S3 bucket name is invalid.": "Le nom du bucket S3 est invalide.",
  "The new Sentinel did not converge with the other two (peers/quorum).":
    "Le nouveau Sentinel n’a pas convergé avec les deux autres (peers/quorum).",
  "The new etcd member was not added as a learner.":
    "Le nouveau membre etcd n’a pas été ajouté en learner.",
  "The new password is too long.": "Le nouveau mot de passe est trop long.",
  "The new Redis primary was not observed.":
    "Le nouveau primary Redis n’a pas été observé.",
  "The S3 endpoint must be a hostname or IP without scheme or path.":
    "Le point de terminaison S3 doit être un nom d’hôte ou une IP sans schéma ni chemin.",
  "The upstream HAProxy access point was not found.":
    "Le point d’accès HAProxy amont est introuvable.",
  "The access point changed or was removed. Refresh its page before preparing a new plan.":
    "Le point d’accès a changé ou a été retiré. Actualisez sa fiche avant de préparer un nouveau plan.",
  "The access point changed.": "Le point d’accès a changé.",
  "Port ": "Le port ",
  "The PgBouncer upstream port changed. Create a new access point.":
    "Le port amont PgBouncer a changé. Créez un nouveau point d’accès.",
  "The PgBouncer upstream port is required for a chain.":
    "Le port amont PgBouncer est requis pour une chaîne.",
  "The published port is already listened on by the host.":
    "Le port publié est déjà écouté sur l’hôte.",
  "The published port is exposed on the chosen address.":
    "Le port publié est exposé sur l’adresse choisie.",
  "The published port listens on all network interfaces of the host.":
    "Le port publié écoute sur toutes les interfaces réseau de l’hôte.",
  "The connect privilege is required.": "Le privilège connect est requis.",
  "TCP probe to ": "Le probe TCP vers ",
  "The proxy has no eligible upstream.":
    "Le proxy ne dispose d’aucun amont éligible.",
  "Sentinel quorum must fit within the placement.":
    "Le quorum Sentinel doit tenir dans le placement.",
  "Sentinel quorum and min-replicas-to-write reduce the risk of isolated writes without providing data consensus.":
    "Le quorum Sentinel et min-replicas-to-write réduisent le risque d’écritures isolées sans constituer un consensus de données.",
  "Configuration reload failed on ":
    "Le rechargement de configuration a échoué sur ",
  "Configuration reload is PostgreSQL-specific; Redis settings are applied live.":
    "Le rechargement de configuration est propre à PostgreSQL ; les réglages Redis sont appliqués à chaud.",
  "Primary fallback is restricted to a read access point.":
    "Le repli sur le primaire est réservé à un point d’accès en lecture.",
  "Direct removal of a primary or unknown role is forbidden; check the primary and switch over first if needed.":
    "Le retrait direct d’un primaire ou d’un rôle inconnu est interdit ; vérifiez le primaire et basculez d’abord si nécessaire.",
  "Removal requires destination proxies to be usable.":
    "Le retrait exige que les proxys de destination soient utilisables.",
  "The load balancer terminates TLS: install a certificate whose name matches the address used by applications, and present the trusted authority to clients.":
    "Le répartiteur termine TLS : installez un certificat dont le nom correspond à l’adresse utilisée par les applications, et présentez l’autorité approuvée aux clients.",
  "The owner role cannot receive a separate grant.":
    "Le rôle propriétaire ne peut pas recevoir de grant séparé.",
  "Secret ": "Le secret ",
  "The saved secret (": "Le secret enregistré (",
  "Server ": "Le serveur ",
  "The SMTP server must be a hostname or IP address without scheme or path.":
    "Le serveur SMTP doit être un nom d’hôte ou une adresse IP sans schéma ni chemin.",
  "The server is unreachable over SSH.": "Le serveur est injoignable en SSH.",
  "The server is not ready for deployment: check Docker Engine and Compose, then retry installation.":
    "Le serveur n’est pas prêt pour le déploiement : vérifiez Docker Engine et Compose, puis relancez l’installation.",
  'Server "': "Le serveur « ",
  "The service is stopped and removed from the node; volumes are kept.":
    "Le service est arrêté et retiré du nœud ; les volumes sont conservés.",
  "Failed to transfer the access service configuration.":
    "Le transfert de la configuration du service d’accès a échoué.",
  "Volume ": "Le volume ",
  "The data volume is kept during removal.":
    "Le volume de données est conservé lors d’un retrait.",
  "The legacy-data volume is already referenced by the workspace; read-only, no changes allowed.":
    "Le volume legacy-data est déjà référencé par le workspace ; lecture seule, aucune modification.",
  "Targets are defined at the preparation step.":
    "Les cibles sont définies à l’étape de préparation.",
  "The cluster containers did not stay running on the server. Check Docker logs and ports, then retry installation.":
    "Les conteneurs du cluster ne sont pas restés actifs sur le serveur. Vérifiez les journaux Docker et les ports, puis relancez l’installation.",
  "Recipients must be unique.": "Les destinataires doivent être uniques.",
  "Seeded hosts are fictional and remain unverified to keep observations stable.":
    "Les hôtes seedés sont fictifs et restent non vérifiés pour garder les observations stables.",
  "PostgreSQL and Patroni ports must differ.":
    "Les ports PostgreSQL et Patroni doivent différer.",
  "etcd client and peer ports must differ.":
    "Les ports client et pair etcd doivent différer.",
  "Server prerequisites changed since plan preparation. Retry preview.":
    "Les prérequis du serveur ont changé depuis la préparation du plan. Relancez la prévisualisation.",
  "Custom settings are validated then applied; secrets, ports, TLS, replication, and volumes remain managed by the platform.":
    "Les réglages personnalisés sont validés puis appliqués ; les secrets, ports, TLS, réplication et volumes restent gérés par la plateforme.",
  "Secrets are encrypted in Pontria, transferred over SSH, and written to the host Compose file (mode 0600).":
    "Les secrets sont chiffrés dans Pontria, transmis par SSH et écrits dans le fichier Compose de l’hôte (mode 0600).",
  "Non-secret environment variables are written to the host Compose file.":
    "Les variables d’environnement non secrètes sont écrites dans le fichier Compose de l’hôte.",
  "PostgreSQL and etcd volumes are kept; no replay runs initdb on an existing volume.":
    "Les volumes PostgreSQL et etcd sont conservés ; aucun rejeu ne relance initdb sur un volume existant.",
  "Frees memory asynchronously on expiration.":
    "Libère la mémoire de façon asynchrone lors d’une expiration.",
  "Frees memory asynchronously on internal deletion.":
    "Libère la mémoire de façon asynchrone lors d’une suppression interne.",
  "Frees memory asynchronously on eviction.":
    "Libère la mémoire de façon asynchrone lors d’une éviction.",
  "Frees memory asynchronously on DEL commands.":
    "Libère la mémoire de façon asynchrone sur les commandes DEL.",
  "Frees memory asynchronously on FLUSH commands.":
    "Libère la mémoire de façon asynchrone sur les commandes FLUSH.",
  "Deferred free DEL": "Libération différée DEL",
  "Deferred free FLUSH": "Libération différée FLUSH",
  "Deferred free server deletion": "Libération différée suppression serveur",
  "Deferred free on expiration": "Libération différée à l’expiration",
  "Deferred free on eviction": "Libération différée à l’éviction",
  "Missing etcd member list.": "Liste des membres etcd absente.",
  "Invalid SQL literal": "Littéral SQL invalide",
  "During proxy replacement: register the new proxies, verify their health, remove the old ones, then confirm removal in Pontria.":
    "Lors d’un remplacement de proxy : enregistrez les nouveaux, vérifiez leur santé, retirez les anciens, puis confirmez le retrait dans Pontria.",
  "The server's SSH access is disabled.":
    "L’accès SSH du serveur est désactivé.",
  "The server's SSH access is no longer valid.":
    "L’accès SSH du serveur n’est plus valide.",
  "SSH access is disabled.": "L’accès SSH est désactivé.",
  "The remote Redis cluster action failed.":
    "L’action cluster Redis distante a échoué.",
  "The remote action failed.": "L’action distante a échoué.",
  "The proxy address changed. Migrate its placement.":
    "L’adresse du proxy a changé. Migrez son placement.",
  "The email address is too long.": "L’adresse e-mail est trop longue.",
  "The external upstream points to a static cluster member. Use an HA endpoint that discovers the primary.":
    "L’amont externe pointe vers un membre statique du cluster. Utilisez un endpoint HA qui découvre le primaire.",
  "Applying the PostgreSQL configuration failed. Check Patroni API access and try again.":
    "L’application de la configuration PostgreSQL a échoué. Vérifiez l’accès à l’API Patroni puis réessayez.",
  "Applying the Redis configuration failed on a node. Check cluster status and retry plan preparation.":
    "L’application de la configuration Redis a échoué sur un nœud. Vérifiez l’état du cluster puis relancez la préparation du plan.",
  "The application must explicitly use this address":
    "L’application doit utiliser cette adresse explicitement",
  "The proxy effect must be confirmed on the host.":
    "L’effet du proxy doit être confirmé sur l’hôte.",
  "The proxy effect remains uncertain. Check the host before requesting another inspection.":
    "L’effet du proxy reste incertain. Vérifiez l’hôte avant de demander une autre inspection.",
  "The plan fingerprint no longer matches the service.":
    "L’empreinte du plan ne correspond plus au service.",
  "The entry point depends on a single proxy.":
    "L’entrée dépend d’un seul proxy.",
  "Docker Compose downloads the image on the host if it is missing.":
    "L’image est téléchargée par Docker Compose sur l’hôte si elle est absente.",
  "Remote inspection did not succeed after several attempts. Check the server's SSH access and retry inspection.":
    "L’inspection distante n’a pas pu aboutir après plusieurs tentatives. Vérifiez l’accès SSH du serveur puis relancez l’inspection.",
  "The server's SSH observation ": "L’observation SSH du serveur ",
  "The server's SSH observation is stale; run a new diagnostic before any decision.":
    "L’observation SSH du serveur est périmée ; relancez un diagnostic avant toute décision.",
  "Pending operation required to confirm removal.":
    "L’opération en attente est requise pour confirmer le retrait.",
  "The step could not complete on the server.":
    "L’étape n’a pas pu aboutir sur le serveur.",
  "The Docker daemon state is unknown.": "L’état du démon Docker est inconnu.",
  "The server state no longer matches the expected state.":
    "L’état du serveur ne correspond plus à celui attendu.",
  "Cluster TLS material or credentials unavailable.":
    "Matériel TLS ou identifiants du cluster indisponible.",
  "Invalid final etcd membership after promotion.":
    "Membership etcd final invalide après promotion.",
  "Target member not found.": "Membre cible introuvable.",
  "Target member or primary not found.": "Membre cible ou primary introuvable.",
  "Invalid PostgreSQL primary member.": "Membre primaire PostgreSQL invalide.",
  "Migrate dependencies before this operation.":
    "Migrez les dépendances avant cette opération.",
  "Invalid SMTP TLS mode.": "Mode TLS SMTP invalide.",
  "Data placement change: one step at a time, removed member volumes kept, no initdb replay.":
    "Modification de placement data : une seule étape à la fois, volumes des membres retirés conservés, pas de rejeu initdb.",
  "Fewer than two proxies: a single proxy does not cover a failure.":
    "Moins de deux proxys : un seul proxy ne couvre pas une panne.",
  "Password ": "Mot de passe ",
  "Saved SMTP password not found.": "Mot de passe SMTP enregistré introuvable.",
  "Saved SMTP password is empty.": "Mot de passe SMTP enregistré vide.",
  "Unreadable SMTP password.": "Mot de passe SMTP illisible.",
  "Role password not found.": "Mot de passe du rôle introuvable.",
  "Memory allocated to VACUUM, CREATE INDEX, and ALTER TABLE operations.":
    "Mémoire allouée aux opérations VACUUM, CREATE INDEX et ALTER TABLE.",
  "Memory allocated for internal sorting or hashing.":
    "Mémoire allouée par tri ou hachage interne.",
  "Maintenance memory": "Mémoire de maintenance",
  "Work memory": "Mémoire de travail",
  "Memory for temporary tables per session.":
    "Mémoire des tables temporaires par session.",
  "Shared memory": "Mémoire partagée",
  "Do not publish PostgreSQL/Redis data ports or Control Plane internal ports.":
    "Ne pas publier les ports de données PostgreSQL/Redis ni les ports internes du Control Plane.",
  "Default planner statistics detail level.":
    "Niveau de détail par défaut des statistiques du planner.",
  "Node 26.15.1 is required (see .nvmrc). Current version: ":
    "Node 26.15.1 est requis (voir .nvmrc). Version actuelle : ",
  "Duplicate Sentinel name.": "Nom de Sentinel dupliqué.",
  "Duplicate database name": "Nom de base de données dupliqué",
  "Reserved database name": "Nom de base de données réservé",
  "Duplicate PostgreSQL member name.": "Nom de membre PostgreSQL dupliqué.",
  "Duplicate Redis member name.": "Nom de membre Redis dupliqué.",
  "Duplicate etcd member name.": "Nom de membre etcd dupliqué.",
  "Invalid hostname": "Nom d’hôte invalide",
  "Reserved Redis username.": "Nom d’utilisateur Redis réservé.",
  "Number of background task cycles per second.":
    "Nombre de cycles de tâches de fond par seconde.",
  "Estimated number of concurrent I/O requests.":
    "Nombre de requêtes E/S simultanées estimées.",
  "Number of replicas resynchronized simultaneously after a failover.":
    "Nombre de réplicas resynchronisés simultanément après une bascule.",
  "Number of samples for eviction approximations.":
    "Nombre d’échantillons pour les approximations d’éviction.",
  "Maximum number of simultaneous client connections.":
    "Nombre maximal de clients connectés simultanément.",
  "Maximum number of simultaneous connections accepted by PostgreSQL.":
    "Nombre maximal de connexions simultanées acceptées par PostgreSQL.",
  "Maximum number of simultaneous autovacuum processes.":
    "Nombre maximal de processus autovacuum simultanés.",
  "Maximum number of simultaneous background processes.":
    "Nombre maximal de processus de fond simultanés.",
  "Maximum number of parallel workers.":
    "Nombre maximal de travailleurs parallèles.",
  "Maximum number of entries kept in the slowlog.":
    "Nombre maximal d’entrées conservées dans le slowlog.",
  "Missing new Sentinel node secret.": "Nouveau secret nœud Sentinel absent.",
  "Missing new replica secret.": "Nouveau secret réplica absent.",
  "Missing new replication secret.": "Nouveau secret réplication absent.",
  "Missing new backup key.": "Nouvelle clé de sauvegarde absente.",
  "Target Redis node not found.": "Nœud Redis cible introuvable.",
  "Target etcd node missing.": "Nœud etcd cible absent.",
  "Healthy etcd node not found in the final context.":
    "Nœud etcd sain introuvable dans le contexte final.",
  "Redis primary node not found.": "Nœud primaire Redis introuvable.",
  "Redis Sentinel nodes not found.": "Nœuds Sentinel Redis introuvables.",
  "Redis data nodes not found.": "Nœuds de données Redis introuvables.",
  "Stale SSH observation for ": "Observation SSH périmée pour ",
  "Stale SSH observation on a Redis cluster server.":
    "Observation SSH périmée sur un serveur du cluster Redis.",
  "Stale SSH observation. Run a diagnostic before applying.":
    "Observation SSH périmée. Lancez un diagnostic avant d’appliquer.",
  "Stale SSH observation. Run a recent diagnostic.":
    "Observation SSH périmée. Lancez un diagnostic récent.",
  "Stale health observation for ": "Observation de santé périmée pour ",
  "Cluster observation interrupted.": "Observation du cluster interrompue.",
  "Stale observation for ": "Observation périmée pour ",
  "Get a recent SSH and SFTP observation.":
    "Obtenir une observation SSH et SFTP récente.",
  "Open monitoring: ": "Ouvrir la supervision : ",
  "Settings requiring a PostgreSQL restart: ":
    "Paramètres nécessitant un redémarrage de PostgreSQL : ",
  "Settings requiring a PostgreSQL restart: work_mem":
    "Paramètres nécessitant un redémarrage de PostgreSQL : work_mem",
  "Patroni rejected the proposed configuration. Check the entered values and retry plan preparation.":
    "Patroni a refusé la configuration proposée. Vérifiez les valeurs saisies puis relancez la préparation du plan.",
  "PgBouncer requires a write PostgreSQL HAProxy from the same cluster as upstream.":
    "PgBouncer exige un HAProxy PostgreSQL d’écriture du même cluster comme amont.",
  "PostgreSQL placement not found.": "Placement PostgreSQL introuvable.",
  "Invalid PostgreSQL placement.": "Placement PostgreSQL invalide.",
  "Primary placement not found.": "Placement du primary introuvable.",
  "Access point missing or changed.": "Point d’accès absent ou modifié.",
  "Access point not found": "Point d’accès introuvable",
  "Dependent access points: ": "Points d’accès dépendants : ",
  "Eviction policy ": "Politique d’éviction ",
  "noeviction policy: writes may fail at the maxmemory limit; this protects queues without guaranteeing availability.":
    "Politique noeviction : les écritures peuvent échouer à la limite maxmemory ; cela protège les files sans garantir la disponibilité.",
  "Pontria — development environment":
    "Pontria — environnement de développement",
  "Invalid backup S3 port.": "Port S3 de sauvegarde invalide.",
  "Invalid SMTP port.": "Port SMTP invalide.",
  "Sentinel port conflicts with Redis on this server.":
    "Port Sentinel en collision avec Redis sur ce serveur.",
  "etcd port conflicts with PostgreSQL on this server.":
    "Port etcd en collision avec PostgreSQL sur ce serveur.",
  "PostgreSQL: dynamic configuration is updated through the Patroni API then reloaded on all members (SIGHUP); no restart is triggered automatically.":
    "PostgreSQL : la configuration dynamique est mise à jour via l’API Patroni puis rechargée sur tous les membres (SIGHUP) ; aucun redémarrage n’est déclenché automatiquement.",
  "For databases, pass TLS through to the proxy. Do not terminate it on the load balancer.":
    "Pour les bases, laissez le TLS aller jusqu’au proxy. Ne le terminez pas sur le répartiteur.",
  "First observed: ": "Première observation : ",
  "Ambiguous or unavailable PostgreSQL primary: etcd replacement refused.":
    "Primary PostgreSQL ambigu ou indisponible : remplacement etcd refusé.",
  "PostgreSQL primary not found.": "Primary PostgreSQL introuvable.",
  "Redis primary not found.": "Primary Redis introuvable.",
  "Primary not found to initialize the new key.":
    "Primary introuvable pour initialiser la nouvelle clé.",
  "Primary not found for backup.": "Primary introuvable pour la sauvegarde.",
  "Primary not found to provision databases.":
    "Primary introuvable pour provisionner les bases.",
  "Background processes": "Processus de fond",
  "Available profile: acknowledged writes may be lost during failover.":
    "Profil disponible : des écrits confirmés peuvent être perdus lors d’un failover.",
  "Strict durability profile: writes may block without an eligible synchronous standby.":
    "Profil durabilité strict : les écritures peuvent bloquer sans standby synchrone éligible.",
  "Balanced profile: Patroni may fall back to asynchronous without an eligible synchronous standby.":
    "Profil équilibré : Patroni peut repasser en asynchrone sans standby synchrone éligible.",
  "Unable to promote the etcd learner after synchronization (":
    "Promotion du learner etcd impossible après synchronisation (",
  "Proxies to register in the Cloudflare LB":
    "Proxys à enregistrer dans le LB Cloudflare",
  "Proxies to register in the load balancer":
    "Proxys à enregistrer dans le répartiteur",
  "Replacement preflight refused (": "Préflight du remplacement refusé (",
  "Plan for Docker Engine installation on the host.":
    "Prévoir l’installation de Docker Engine sur l’hôte.",
  "Plan for Docker Compose installation or verification.":
    "Prévoir l’installation ou la vérification de Docker Compose.",
  "Remote purge failed on a server (":
    "Purge distante impossible sur un serveur (",
  "Purge failed.": "Purge échouée.",
  "Minimum amount of WAL retained for replicas.":
    "Quantité minimale de WAL conservée pour les réplicas.",
  "Sentinel quorum lost on ": "Quorum Sentinel perdu sur ",
  "Insufficient healthy Sentinel quorum: the other two voters must be healthy.":
    "Quorum Sentinel sain insuffisant : les deux autres votants doivent être sains.",
  "etcd quorum lost on ": "Quorum etcd perdu sur ",
  "Insufficient healthy etcd quorum: the other two voters must be healthy before replacement.":
    "Quorum etcd sain insuffisant : les deux autres votants doivent être sains avant remplacement.",
  "Reload the PostgreSQL configuration on all members through the Patroni API (SIGHUP); no outage is caused.":
    "Rechargement de la configuration PostgreSQL sur tous les membres via l’API Patroni (SIGHUP) ; aucune coupure n’est provoquée.",
  "Redis: settings are applied live on each data node (CONFIG SET then CONFIG REWRITE) and on each Sentinel (SENTINEL SET then FLUSHCONFIG).":
    "Redis : les paramètres sont appliqués à chaud sur chaque nœud de données (CONFIG SET puis CONFIG REWRITE) et à chaque Sentinel (SENTINEL SET puis FLUSHCONFIG).",
  "Redis: no PITR; approximate RPO at the last snapshot.":
    "Redis : pas de PITR ; RPO approximatif au dernier snapshot.",
  "Redis must keep a memory margin above maxmemory.":
    "Redis doit conserver une marge mémoire au-dessus de maxmemory.",
  "Controlled restart of member ": "Redémarrage contrôlé du membre ",
  "Restart refused by Patroni (": "Redémarrage refusé par Patroni (",
  "Enter the field ": "Renseignez le champ ",
  "Enter the secret ": "Renseignez le secret ",
  "Uncertain Redis recovery after inspection.":
    "Reprise Redis incertaine après inspection.",
  "Uncertain cluster recovery after inspection.":
    "Reprise cluster incertaine après inspection.",
  "Isolated Redis restore failed (": "Restauration Redis isolée impossible (",
  "Isolated Redis restore failed.": "Restauration Redis isolée impossible.",
  "Isolated restore only: no automatic endpoint failover or source overwrite.":
    "Restauration isolée uniquement : aucune bascule automatique des endpoints ni écrasement de la source.",
  "Isolated restore failed on pg-staging":
    "Restauration isolée échouée sur pg-staging",
  "Restore not supported.": "Restauration non supportée.",
  "Isolated pgBackRest restore failed (":
    "Restauration pgBackRest isolée impossible (",
  "Isolated pgBackRest restore failed.":
    "Restauration pgBackRest isolée impossible.",
  "Restore SQLite into an isolated Control Plane instance with the separate master key.":
    "Restaurer SQLite dans une instance Control Plane isolée avec la clé maître séparée.",
  "Restore with pgBackRest in a dedicated container and promote to the UTC target.":
    "Restaurer avec pgBackRest dans un conteneur dédié et promouvoir à la cible UTC.",
  "Restore the RDB into an isolated Redis instance, check keyspace/TTL/ACL before switching clients.":
    "Restaurer le RDB dans une instance Redis isolée, vérifier keyspace/TTL/ACL avant bascule client.",
  "Replication lag ": "Retard de réplication ",
  "Remove dependent access points first before removing the cluster.":
    "Retirez d’abord les points d’accès dépendants avant de retirer le cluster.",
  "Remove grants on this role before deleting it.":
    "Retirez les accès accordés à ce rôle avant suppression.",
  "Standby feedback": "Retour d’information standby",
  "Inconsistent etcd removal: ": "Retrait etcd incohérent : ",
  "Incomplete removal on a server (": "Retrait incomplet sur un serveur (",
  "PKI rotation interrupted before ": "Rotation PKI interrompue avant ",
  "Internal PostgreSQL credential rotation only.":
    "Rotation des identifiants internes PostgreSQL uniquement.",
  "Internal Redis credential rotation only.":
    "Rotation des identifiants internes Redis uniquement.",
  "SQL role rotation failed (": "Rotation des rôles SQL impossible (",
  "Rotation pending for this role.": "Rotation en attente pour ce rôle.",
  "Health rotation blocked: active PgBouncer access points use this password.":
    "Rotation health bloquée : des points d’accès PgBouncer actifs utilisent ce mot de passe.",
  "Rule: ": "Règle : ",
  "Invalid image reference": "Référence d’image invalide",
  "Persistent settings": "Réglages persistants",
  "Reset: pnpm dev:reset then pnpm dev":
    "Réinitialiser : pnpm dev:reset puis pnpm dev",
  "Existing TCP load balancer: remove the old backends, confirm removal in the exposure, then resume the operation before draining.":
    "Répartiteur TCP existant : retirez les anciens backends, confirmez le retrait dans l’exposition puis reprenez l’opération avant le drain.",
  "Existing TCP load balancer: remove the old backends, confirm removal in the exposure, then resume the operation.":
    "Répartiteur TCP existant : retirez les anciens backends, confirmez le retrait dans l’exposition puis reprenez l’opération.",
  "Access replica not found.": "Réplique d’accès introuvable.",
  "Unreadable SMTP response.": "Réponse SMTP illisible.",
  "Invalid etcd membership response.": "Réponse de membership etcd invalide.",
  "Incomplete etcd response after adding learner.":
    "Réponse etcd incomplète après ajout learner.",
  "Incomplete etcd response after promotion.":
    "Réponse etcd incomplète après promotion.",
  "Incomplete etcd response after removal.":
    "Réponse etcd incomplète après retrait.",
  "Allowed network (CIDR)": "Réseau autorisé (CIDR)",
  "Missing network or host key.": "Réseau ou clé d’hôte manquant.",
  "Redis cluster port reservation missing.":
    "Réservation de port du cluster Redis absente.",
  "Cluster port reservation missing.":
    "Réservation de port du cluster absente.",
  "Incomplete proxy reservations.": "Réservations du proxy incomplètes.",
  "Uncertain Redis result. Read-only inspection required.":
    "Résultat Redis incertain. Inspection en lecture seule requise.",
  "Uncertain Redis result.": "Résultat Redis incertain.",
  "Uncertain cluster result. Read-only inspection required.":
    "Résultat cluster incertain. Inspection en lecture seule requise.",
  "Uncertain cluster result.": "Résultat cluster incertain.",
  "Uncertain remote result. Read-only inspection required.":
    "Résultat distant incertain. Inspection en lecture seule requise.",
  "Uncertain remote result.": "Résultat distant incertain.",
  "Uncertain pgBackRest result.": "Résultat pgBackRest incertain.",
  "PostgreSQL role not found.": "Rôle PostgreSQL introuvable.",
  "Role still being created.": "Rôle encore en cours de création.",
  "Primary role not unique or missing on ":
    "Rôle primaire non unique ou absent sur ",
  "Duplicate owner role": "Rôle propriétaire dupliqué",
  "Owner role not found.": "Rôle propriétaire introuvable.",
  "Reserved owner role.": "Rôle propriétaire réservé.",
  "Reserved role": "Rôle réservé",
  "Recent verified PostgreSQL backup required.":
    "Sauvegarde PostgreSQL vérifiée récente requise.",
  "Deployment secret not found.": "Secret de déploiement introuvable.",
  "Unresolved deployment secret.": "Secret de déploiement non résolu.",
  "Inconsistent rotation secret.": "Secret de rotation incohérent.",
  "Pending internal rotation secret unavailable.":
    "Secret de rotation interne en attente indisponible.",
  "Inconsistent role secret.": "Secret de rôle incohérent.",
  "Role secret not found.": "Secret de rôle introuvable.",
  "Cluster initial credentials secret unavailable.":
    "Secret des identifiants initiaux du cluster indisponible.",
  "Cluster initial credentials secret not found.":
    "Secret des identifiants initiaux du cluster introuvable.",
  "Role secret unavailable.": "Secret du rôle indisponible.",
  "Seed         existing data kept":
    "Seed         données existantes conservées",
  "Seed         demo dataset created": "Seed         jeu de démonstration créé",
  "Target Sentinel not found in the specification.":
    "Sentinel cible introuvable dans la spécification.",
  "Invalid SMTP server.": "Serveur SMTP invalide.",
  "Invalid Redis cluster target server.":
    "Serveur cible du cluster Redis invalide.",
  "Invalid cluster target server.": "Serveur cible du cluster invalide.",
  "Inventory server": "Serveur inventaire",
  "Service not found.": "Service introuvable.",
  "SQL logging threshold (ms)": "Seuil de journalisation SQL (ms)",
  "Latency monitor threshold (ms)": "Seuil moniteur de latence (ms)",
  "If you receive this message, email alert configuration is working.":
    "Si vous recevez ce message, la configuration des alertes par e-mail fonctionne.",
  "pgBackRest source not found.": "Source pgBackRest introuvable.",
  "Unreadable cluster specification.": "Spécification du cluster illisible.",
  "Invalid service specification.": "Spécification du service invalide.",
  "Unreadable existing cluster specification.":
    "Spécification existante du cluster illisible.",
  "Redis cluster specification or secrets not found.":
    "Spécification ou secrets du cluster Redis introuvables.",
  "Cluster specification or secrets not found.":
    "Spécification ou secrets du cluster introuvables.",
  "Redis specifications not found.": "Spécifications Redis introuvables.",
  "Cluster specifications not found.":
    "Spécifications du cluster introuvables.",
  "S3 storage: timeout exceeded.": "Stockage S3 : délai dépassé.",
  "Function tracking": "Suivi des fonctions",
  "On the load balancer, check HTTP health of the proxies (":
    "Sur le répartiteur, contrôlez la santé HTTP des proxys (",
  "Switchover refused by Patroni (": "Switchover refusé par Patroni (",
  "S3 synchronization: unable to enable on ":
    "Synchronisation S3 : activation impossible sur ",
  "S3 synchronization: unable to upload files on ":
    "Synchronisation S3 : dépôt des fichiers impossible sur ",
  "S3 synchronization: unable to initialize stanzas (":
    "Synchronisation S3 : initialisation des stanzas impossible (",
  "Parallel synchronization": "Synchronisations parallèles",
  "Select at least one proxy server.":
    "Sélectionnez au moins un serveur proxy.",
  "TLS and SCRAM are enabled; SQL access remains limited to the private network.":
    "TLS et SCRAM sont activés ; les accès SQL restent limités au réseau privé.",
  "TLS passed through to the proxy: the certificate presented is the proxy's. The client must trust the access point authority.":
    "TLS transmis au proxy : le certificat présenté est celui du proxy. Le client doit faire confiance à l’autorité du point d’accès.",
  "TLS, client/replica/Sentinel ACLs, and persistent volumes are enabled; ports remain on the private network.":
    "TLS, ACL client/réplica/Sentinel et volumes persistants sont activés ; les ports restent sur le réseau privé.",
  "Retained WAL size": "Taille WAL conservée",
  "PostgreSQL shared cache size.": "Taille du cache partagé PostgreSQL.",
  "Minimum size of logged temporary files (-1 disables).":
    "Taille minimale des fichiers temporaires journalisés (-1 désactive).",
  "Test the connection from an approved client, then verify the exposure in Pontria.":
    "Testez la connexion depuis un client approuvé, puis vérifiez l’exposition dans Pontria.",
  "All servers share the same failure domain: SPOF risk.":
    "Tous les serveurs partagent un même domaine de panne : risque de SPOF.",
  "Forwards standby activity to the primary to limit conflicts.":
    "Transmet l’activité du standby au primaire pour limiter les conflits.",
  "Parallel workers": "Travailleurs parallèles",
  "Incompatible backup type.": "Type de sauvegarde incompatible.",
  "Unsupported backup type.": "Type de sauvegarde non supporté.",
  "Forbidden SQL statement type": "Type d’instruction SQL non autorisé",
  "Unsupported PostgreSQL task.": "Tâche PostgreSQL non supportée.",
  "Unsupported Redis task.": "Tâche Redis non supportée.",
  "Task failed.": "Tâche échouée.",
  "Download the artifact or WAL and verify checksum/encryption before opening.":
    "Télécharger l’artefact ou les WAL et vérifier le checksum/chiffrement avant ouverture.",
  "An old Redis secret is still accepted after rotation.":
    "Un ancien secret Redis reste accepté après rotation.",
  "A healthy PostgreSQL cluster is required.":
    "Un cluster PostgreSQL sain est requis.",
  "A healthy Redis cluster is required.": "Un cluster Redis sain est requis.",
  "A cluster is required for this backup.":
    "Un cluster est requis pour cette sauvegarde.",
  "A conflict prevents deployment on the server.":
    "Un conflit empêche le déploiement sur le serveur.",
  "A diagnostic is running for this server. Try again when it finishes.":
    "Un diagnostic est en cours pour ce serveur. Réessayez après sa fin.",
  "A development environment is already running (pid ":
    "Un environnement de développement tourne déjà (pid ",
  "An existing member cannot change its name or ports in this plan; use a temporary member or a dedicated migration.":
    "Un membre existant ne peut pas changer de nom ou de ports dans ce plan ; utilisez un membre temporaire ou une migration dédiée.",
  "A port required by the cluster is already in use on the server.":
    "Un port requis par le cluster est déjà utilisé sur le serveur.",
  "A Redis cluster server no longer has a verified SSH connection.":
    "Un serveur du cluster Redis n’a plus d’accès SSH vérifié.",
  "A cluster server was not found in this workspace.":
    "Un serveur du cluster est introuvable dans cet espace.",
  "A server can host only one Sentinel for the cluster.":
    "Un serveur ne peut héberger qu'un Sentinel du cluster.",
  "A server can host only one PostgreSQL member of the cluster.":
    "Un serveur ne peut héberger qu'un membre PostgreSQL du cluster.",
  "A server can host only one Redis member of the cluster.":
    "Un serveur ne peut héberger qu'un membre Redis du cluster.",
  "A server can host only one etcd voter of the cluster.":
    "Un serveur ne peut héberger qu'un votant etcd du cluster.",
  "A single proxy is a single point of failure at the entry point.":
    "Un seul proxy constitue un point de panne à l’entrée.",
  "A required item was not found on the server.":
    "Un élément requis est introuvable sur le serveur.",
  "A loop exists between access points. Fix their upstream configuration.":
    "Une boucle existe entre les points d’accès. Corrigez la configuration de leurs amonts.",
  "A new resource requires generation 1.":
    "Une nouvelle ressource exige la génération 1.",
  "An operation is running or blocked on this cluster. Finish or resume it before deleting it.":
    "Une opération est en cours ou bloquée sur ce cluster. Terminez-la ou relancez-la avant de le supprimer.",
  "An isolated restore failed; check the details and start a new plan.":
    "Une restauration isolée a échoué ; vérifiez les détails et relancez un plan.",
  "A recent verified PostgreSQL backup is required before removing a data member.":
    "Une sauvegarde PostgreSQL vérifiée récente est requise avant le retrait d’un membre data.",
  "A recent verified pg_full backup is required before rotating internal credentials.":
    "Une sauvegarde pg_full vérifiée récente est requise avant rotation des identifiants internes.",
  "A recent verified redis_rdb backup is required before rotating internal Redis credentials.":
    "Une sauvegarde redis_rdb vérifiée récente est requise avant rotation des identifiants internes Redis.",
  "Only one data placement change at a time is allowed.":
    "Une seule modification de placement data à la fois est autorisée.",
  "A step did not complete.": "Une étape n’a pas abouti.",
  "Redis ACL user already declared.": "Utilisateur ACL Redis déjà déclaré.",
  "Redis ACL user not found.": "Utilisateur ACL Redis introuvable.",
  "Inconsistent user.": "Utilisateur incohérent.",
  "Use only Redis event class letters (e.g. Ex).":
    "Utilisez uniquement des lettres de classes d’événements Redis (ex. Ex).",
  "Invalid environment value": "Valeur d’environnement invalide",
  "Cloudflare read-only validation refused (":
    "Validation Cloudflare en lecture seule refusée (",
  "Invalid validation": "Validation invalide",
  "For proxies, encrypt the second link or place them on a dedicated private network.":
    "Vers les proxys, chiffrez la seconde liaison ou placez-les sur un réseau privé dédié.",
  "Managed volume not found in inventory.":
    "Volume géré introuvable dans l’inventaire.",
  "Volume outside cluster scope.": "Volume hors du périmètre du cluster.",
  "Volume outside deployment scope.":
    "Volume hors du périmètre du déploiement.",
  "Target etcd voter not found in the specification.":
    "Votant etcd cible introuvable dans la spécification.",
  "Redis ACL verification failed.": "Vérification ACL Redis impossible.",
  "Client verification": "Vérification client",
  "Unable to verify the new Redis secret.":
    "Vérification du nouveau secret Redis impossible.",
  "Unable to verify the new Sentinel node secret.":
    "Vérification du nouveau secret nœud Sentinel impossible.",
  "Unable to verify the Sentinel node.":
    "Vérification finale du nœud Sentinel impossible.",
  "Unable to verify the Redis secret.":
    "Vérification finale du secret Redis impossible.",
  "Unable to verify ACL rotation.": "Vérification rotation ACL impossible.",
  "Check the Docker service and dedicated account permissions.":
    "Vérifier le service Docker et les droits du compte dédié.",
  "Check the Docker daemon state from the host.":
    "Vérifier l’état du démon Docker depuis l’hôte.",
  "Watchdog auto/off: no split-brain certification through hardware fencing.":
    "Watchdog auto/off : aucune certification anti-split-brain par fencing matériel.",
  "Watchdog required: profile not certified without dedicated hardware validation.":
    "Watchdog requis : profil non certifié sans validation matérielle dédiée.",
  "[Pontria] Test email": "[Pontria] E-mail de test",
  "allkeys read/write, dangerous commands refused (flush/config/acl/shutdown/failover/replicaof)":
    "allkeys read/write, commandes dangereuses refusées (flush/config/acl/shutdown/failover/replicaof)",
  "allkeys read/write, dangerous commands refused":
    "allkeys read/write, commandes dangereuses refusées",
  "PostgreSQL cluster after etcd replacement":
    "cluster PostgreSQL après remplacement etcd",
  "Redis cluster after Sentinel replacement":
    "cluster Redis après remplacement Sentinel",
  "Redis cluster after internal rotation":
    "cluster Redis après rotation interne",
  "Resend API key": "clé API Resend",
  differ: "différer",
  "strict durability": "durabilité strict",
  deployment: "déploiement",
  deployments: "déploiements",
  "message sending": "envoi du message",
  "unknown error": "erreur inconnue",
  "etcd rejected the membership operation (":
    "etcd a refusé l’opération de membership (",
  "the SSH connection failed": "la connexion SSH a échoué",
  "the SSH diagnostic failed": "le diagnostic SSH a échoué",
  "the SSH diagnostic did not return usable information":
    "le diagnostic SSH n’a pas fourni d’informations exploitables",
  "SFTP transfer is not verified": "le transfert SFTP n’est pas vérifié",
  "read-only, dangerous commands refused":
    "lecture seule, commandes dangereuses refusées",
  "read-only, limited key pattern, dangerous commands refused":
    "lecture seule, motif de clés limité, commandes dangereuses refusées",
  "read/write, dangerous commands refused":
    "lecture/écriture, commandes dangereuses refusées",
  "read/write, limited key pattern, dangerous commands refused":
    "lecture/écriture, motif de clés limité, commandes dangereuses refusées",
  "system information was not collected":
    "les informations système n’ont pas été collectées",
  "disk space reclamation": "libération de l’espace disque",
  "Docker Engine state is unknown": "l’état de Docker Engine est inconnu",
  "SMTP password": "mot de passe SMTP",
  "correlated failure": "panne corrélée",
  "reads and writes on the primary":
    "permet de lire et d’écrire sur le primaire",
  "pgBackRest failed (": "pgBackRest a échoué (",
  "promotion refused": "promotion refusée",
  "prerequisites not met": "prérequis non satisfaits",
  "rolling credential rotation ": "rotation roulante des identifiants ",
  "physical distribution is not guaranteed":
    "répartition physique n’est pas garantie",
  replica: "réplica",
  replicas: "réplicas",
  "s. An HTTP 200 response is expected, otherwise the proxy is removed.":
    "s. Une réponse 200 est attendue, sinon le proxy est retiré.",
  "secrets are encrypted": "secrets sont chiffrés",
  downloaded: "téléchargée",
  "a cluster server": "un serveur du cluster",
  "volumes are kept": "volumes sont conservés",
  "Application step failed: ": "Étape application impossible: ",
  "Invalid access step.": "Étape d’accès invalide.",
  "File step failed: ": "Étape fichiers impossible: ",
  "Keyspace events": "Événements keyspace",
  listened: "écouté",
  "write-only, reads and dangerous commands refused":
    "écriture seule, lecture et commandes dangereuses refusées",
  "write-only, limited key pattern, dangerous commands refused":
    "écriture seule, motif de clés limité, commandes dangereuses refusées",
};

export default messages;
