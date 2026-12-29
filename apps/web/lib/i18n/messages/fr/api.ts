const messages: Record<string, string> = {
  "Check the engine, target, and ports. The Redis proxy is disabled. Use native Sentinel.":
    "Vérifiez le moteur, la cible et les ports. Le proxy Redis est désactivé. Utilisez Sentinel natif.",
  "Cluster not found.": "Cluster introuvable.",
  "This access type is unavailable for this cluster.":
    "Ce type d’accès est indisponible pour ce cluster.",
  "Primary fallback applies to reads only.":
    "Le repli primaire concerne uniquement la lecture.",
  "A static cluster member cannot serve as an HA upstream. Declare an endpoint that discovers the primary.":
    "Un membre statique du cluster ne peut pas servir d’amont HA. Déclarez un endpoint qui découvre le primaire.",
  "The upstream HAProxy access point was not found in this cluster.":
    "Le point d’accès HAProxy amont est introuvable dans ce cluster.",
  "The PgBouncer upstream must be a write PostgreSQL HAProxy.":
    "L’amont PgBouncer doit être un HAProxy PostgreSQL d’écriture.",
  "This access point name is already in use.":
    "Ce nom de point d’accès est déjà utilisé.",
  "Check the placements, ports, and settings of the HAProxy + PgBouncer chain.":
    "Vérifiez les placements, les ports et les réglages de la chaîne HAProxy + PgBouncer.",
  "The chain HAProxy requires a distinct TLS passthrough port for PgBouncer.":
    "Le HAProxy de chaîne exige un port TLS passthrough distinct pour PgBouncer.",
  "Select at least one server for HAProxy and one for PgBouncer.":
    "Choisissez au moins un serveur pour HAProxy et pour PgBouncer.",
  "The chain requires an active PostgreSQL cluster.":
    "La chaîne exige un cluster PostgreSQL actif.",
  "Every server in the chain must have a verified SSH connection.":
    "Chaque serveur de la chaîne doit disposer d’une connexion SSH vérifiée.",
  "A port or name in the chain was reserved concurrently.":
    "Un port ou nom de la chaîne a été réservé concurremment.",
  "Access point not found.": "Point d’accès introuvable.",
  "No certificate available.": "Aucun certificat disponible.",
  "An SMTP password is required to save this server.":
    "Le mot de passe SMTP est requis pour enregistrer ce serveur.",
  "A Resend API key is required to save this configuration.":
    "La clé API Resend est requise pour enregistrer cette configuration.",
  "Check the form fields.": "Vérifiez les champs du formulaire.",
  "Request origin rejected.": "Origine de la requête refusée.",
  "The service is unavailable.": "Le service est indisponible.",
  "This resource was not found.": "Cette ressource est introuvable.",
  "Too many sign-in attempts. Try again later.":
    "Trop de tentatives de connexion. Réessayez plus tard.",
  "The administrator account already exists.":
    "Le compte administrateur existe déjà.",
  "Invalid setup token.": "Jeton d’installation invalide.",
  "Sign in to continue.": "Connectez-vous pour continuer.",
  "You do not have access to this action.":
    "Vous n’avez pas accès à cette action.",
  "An account already uses this email address.":
    "Un compte utilise déjà cette adresse e-mail.",
  "This account was not found.": "Ce compte est introuvable.",
  "You cannot change your own role.":
    "Vous ne pouvez pas modifier votre propre rôle.",
  "The workspace must keep at least one administrator.":
    "L’espace doit conserver au moins un administrateur.",
  "You cannot remove your own account.":
    "Vous ne pouvez pas retirer votre propre compte.",
  "An S3 secret key is required to save this configuration.":
    "La clé secrète S3 est requise pour enregistrer cette configuration.",
  "The saved S3 secret key was not found. Enter it again.":
    "La clé secrète S3 enregistrée est introuvable. Saisissez-la à nouveau.",
  "Unsupported cluster engine.": "Moteur de cluster non pris en charge.",
  "The cluster's declared configuration is unreadable.":
    "Configuration déclarée du cluster illisible.",
  "Redis cluster not found.": "Cluster Redis introuvable.",
  "PostgreSQL cluster not found.": "Cluster PostgreSQL introuvable.",
  "Check the role name and password.":
    "Vérifiez le nom du rôle et le mot de passe.",
  "Cluster not ready.": "Cluster non prêt.",
  "This role already exists on the cluster.":
    "Ce rôle existe déjà sur le cluster.",
  "Secret rotation is restricted to administrators.":
    "La rotation des secrets est réservée aux administrateurs.",
  "Role not found.": "Rôle introuvable.",
  "Invalid rotation mode.": "Mode de rotation invalide.",
  "This role has no rotatable secret.":
    "Ce rôle ne dispose pas d’un secret rotatif.",
  "A rotation is already pending.": "Une rotation est déjà en attente.",
  "No pending rotation.": "Aucune rotation en attente.",
  "Revealing credentials is restricted to administrators.":
    "La révélation des identifiants est réservée aux administrateurs.",
  "Password required.": "Mot de passe requis.",
  "Incorrect administrator password.": "Mot de passe administrateur incorrect.",
  "No secret available.": "Aucun secret disponible.",
  "Secret unavailable.": "Secret indisponible.",
  "Secret unreadable or inconsistent.": "Secret illisible ou incohérent.",
  "Deleting a role is restricted to administrators.":
    "La suppression d’un rôle est réservée aux administrateurs.",
  "Confirmation required.": "Confirmation requise.",
  "Enter the exact role name to confirm its deletion.":
    "Saisissez exactement le nom du rôle pour confirmer sa suppression.",
  "A rotation is pending for this role; apply it before deletion.":
    "Une rotation est en attente pour ce rôle ; appliquez-la avant suppression.",
  "Revoke access granted to this role before deleting it.":
    "Retirez les accès accordés à ce rôle avant de le supprimer.",
  "Check the database and role identifiers.":
    "Vérifiez les identifiants de base et de rôle.",
  "The built-in postgres role cannot be recreated.":
    "Le rôle intégré postgres ne peut pas être recréé.",
  "This database already exists on the cluster.":
    "Cette base existe déjà sur le cluster.",
  "Owner role not found or still being created.":
    "Rôle propriétaire introuvable ou encore en cours de création.",
  "Database not found.": "Base introuvable.",
  "Invalid privileges.": "Privilèges invalides.",
  "The owner role already has all privileges on this database.":
    "Le rôle propriétaire possède déjà tous les droits sur cette base.",
  "Access not found.": "Accès introuvable.",
  "The owner role cannot be revoked from its database.":
    "Le rôle propriétaire ne peut pas être retiré de sa base.",
  "Invalid new owner.": "Nouveau propriétaire invalide.",
  "The database already belongs to this role.":
    "La base appartient déjà à ce rôle.",
  "Transfer of objects owned by postgres is denied.":
    "Le transfert des objets détenus par postgres est refusé.",
  "The new owner must be a ready role.":
    "Le nouveau propriétaire doit être un rôle prêt.",
  "Deleting a database is restricted to administrators.":
    "La suppression d’une base est réservée aux administrateurs.",
  "Typed confirmation required.": "Confirmation typée requise.",
  "Protected database cannot be deleted.": "Base réservée non supprimable.",
  "Enter the exact database name to confirm deletion.":
    "Saisissez exactement le nom de la base pour confirmer la suppression.",
  "A recent verified PostgreSQL backup is required before deletion.":
    "Une sauvegarde PostgreSQL vérifiée récente est requise avant suppression.",
  "Invalid or oversized SQL migration.":
    "Migration SQL invalide ou trop volumineuse.",
  "Check the user, typed policy, and key pattern.":
    "Vérifiez l’utilisateur, la politique typée et le motif de clés.",
  "This ACL user already exists.": "Cet utilisateur ACL existe déjà.",
  "Redis ACL rotation is restricted to administrators.":
    "La rotation ACL Redis est réservée aux administrateurs.",
  "Redis ACL not found.": "ACL Redis introuvable.",
  "Deleting a Redis ACL user is restricted to administrators.":
    "La suppression d’un utilisateur ACL Redis est réservée aux administrateurs.",
  "Enter the exact user name to confirm deletion.":
    "Saisissez exactement le nom de l’utilisateur pour confirmer la suppression.",
  "Revealing Redis credentials is restricted to administrators.":
    "La révélation des identifiants Redis est réservée aux administrateurs.",
  "Username and password required.": "Utilisateur et mot de passe requis.",
  "Missing Redis specification.": "Spécification Redis absente.",
  "ACL secret unavailable.": "Secret ACL indisponible.",
  "Initial cluster credentials unavailable.":
    "Identifiants initiaux du cluster indisponibles.",
  "Client secret unreadable or inconsistent.":
    "Secret client illisible ou incohérent.",
  "ACL user not found.": "Utilisateur ACL introuvable.",
  "PKI rotation is restricted to administrators.":
    "La rotation PKI est réservée aux administrateurs.",
  "Invalid rotation request.": "Demande de rotation invalide.",
  "PKI rotation is available for PostgreSQL in this increment.":
    "La rotation PKI est disponible pour PostgreSQL dans cet incrément.",
  "A lifecycle task is already running for this cluster.":
    "Une tâche de cycle de vie est déjà en cours pour ce cluster.",
  "Removing a cluster is restricted to administrators.":
    "Le retrait d’un cluster est réservé aux administrateurs.",
  "This cluster is already deleted.": "Ce cluster est déjà supprimé.",
  "This cluster is already removed.": "Ce cluster est déjà retiré.",
  "An operation is running or stuck on this cluster. Stop or resume it before deleting.":
    "Une opération est en cours ou bloquée sur ce cluster. Arrêtez-la ou relancez-la avant de le supprimer.",
  "Remove dependent access points first.":
    "Retirez d’abord les points d’accès dépendants.",
  "A recent verified backup is required before removing the cluster.":
    "Une sauvegarde vérifiée récente est requise avant de retirer le cluster.",
  "Viewing internal credentials is restricted to administrators.":
    "La vue des identifiants internes est réservée aux administrateurs.",
  "Rotating internal credentials is restricted to administrators.":
    "La rotation des identifiants internes est réservée aux administrateurs.",
  "Mode, confirmation, and typed targets required.":
    "Mode, confirmation et cibles typés requis.",
  "This cluster is removed.": "Ce cluster est retiré.",
  "A healthy cluster is required.": "Un cluster sain est requis.",
  "Enter the exact cluster name to confirm rotation.":
    "Saisissez exactement le nom du cluster pour confirmer la rotation.",
  "An internal credential rotation is already pending.":
    "Une rotation d’identifiants internes est déjà en attente.",
  "No pending internal credential rotation.":
    "Aucune rotation d’identifiants internes en attente.",
  "Rotation targets are incompatible with the cluster engine.":
    "Cibles de rotation incompatibles avec le moteur du cluster.",
  "Health rotation blocked: active PgBouncer access points use this password; remove/reapply them first.":
    "Rotation health bloquée : des points d’accès PgBouncer actifs utilisent ce mot de passe ; retirez/réappliquez-les d’abord.",
  "Replacing a voter is restricted to administrators.":
    "Le remplacement d’un votant est réservé aux administrateurs.",
  "Check the target member and replacement server.":
    "Vérifiez le membre cible et le serveur de remplacement.",
  "The cluster is not in a state that allows replacement.":
    "Le cluster n’est pas dans un état permettant le remplacement.",
  "Enter the exact cluster name to confirm replacement.":
    "Saisissez exactement le nom du cluster pour confirmer le remplacement.",
  "Redis specification unreadable.": "Spécification Redis illisible.",
  "Sentinel voter not found in this cluster.":
    "Votant Sentinel introuvable dans ce cluster.",
  "The replacement server must differ from the old one.":
    "Le serveur de remplacement doit différer de l’ancien.",
  "This server is already a Sentinel voter of the cluster.":
    "Ce serveur est déjà votant Sentinel du cluster.",
  "PostgreSQL specification unreadable.": "Spécification PostgreSQL illisible.",
  "etcd voter not found in this cluster.":
    "Votant etcd introuvable dans ce cluster.",
  "This server is already an etcd voter of the cluster.":
    "Ce serveur est déjà votant etcd du cluster.",
  "A recent verified backup is required before replacing a voter.":
    "Une sauvegarde vérifiée récente est requise avant remplacement d’un votant.",
  "Requesting a purge is restricted to administrators.":
    "La demande de purge est réservée aux administrateurs.",
  "Confirmation, reauthentication, and reason required.":
    "Confirmation, réauthentification et motif requis.",
  "The cluster must be removed before requesting a purge.":
    "Le cluster doit être retiré avant toute demande de purge.",
  "Enter the exact cluster name to confirm the purge.":
    "Saisissez exactement le nom du cluster pour confirmer la purge.",
  "Administrator reauthentication denied.":
    "Réauthentification administrateur refusée.",
  "A purge request is already active for this cluster.":
    "Une demande de purge est déjà active pour ce cluster.",
  "A recent verified backup is required before purging.":
    "Une sauvegarde vérifiée récente est requise avant purge.",
  "No retained volume is inventoried for this cluster.":
    "Aucun volume retenu n’est inventorié pour ce cluster.",
  "Volume inventory too large for a purge.":
    "Inventaire de volumes trop volumineux pour une purge.",
  "Reading purge requests is restricted to administrators.":
    "La lecture des demandes de purge est réservée aux administrateurs.",
  "Approving a purge is restricted to administrators.":
    "L’approbation de purge est réservée aux administrateurs.",
  "Purge request not found.": "Demande de purge introuvable.",
  "Confirmation and reauthentication required.":
    "Confirmation et réauthentification requises.",
  "This purge request is no longer awaiting approval.":
    "Cette demande de purge n’est plus en attente d’approbation.",
  "This purge request has expired; create a new one.":
    "Cette demande de purge a expiré ; créez-en une nouvelle.",
  "You have already approved this purge request.":
    "Vous avez déjà approuvé cette demande de purge.",
  "A task is already running for this cluster.":
    "Une tâche est déjà en cours pour ce cluster.",
  "Approval already recorded for this administrator.":
    "Approbation déjà enregistrée pour cet administrateur.",
  "Task not found.": "Tâche introuvable.",
  "Invalid accessPointId filter.": "Filtre accessPointId invalide.",
  "Check the host, port, TLS, and health check of the load balancer.":
    "Vérifiez l’hôte, le port, le TLS et le health check du répartiteur.",
  "An external LB targets an active proxy access point (HAProxy or PgBouncer).":
    "Un LB externe cible un point d’accès proxy actif (HAProxy ou PgBouncer).",
  "Deploy at least one proxy before creating its LB exposure.":
    "Déployez au moins un proxy avant de créer son exposition LB.",
  "This host/port exposure already exists on this access point.":
    "Cette exposition hôte/port existe déjà sur ce point d’accès.",
  "This exposure already exists.": "Cette exposition existe déjà.",
  "Exposure not found.": "Exposition introuvable.",
  "Check the exposure generation and fields.":
    "Vérifiez la génération et les champs de l’exposition.",
  "The exposure generation has changed.":
    "La génération de l’exposition a changé.",
  "This exposure cannot be modified through this endpoint.":
    "Cette exposition n’est pas modifiable par cet endpoint.",
  "The exposure changed during the update.":
    "L’exposition a changé pendant la mise à jour.",
  "This exposure has no external access guide.":
    "Cette exposition n’a pas de guide d’accès externe.",
  "Check the probe or operation to confirm.":
    "Vérifiez la sonde ou l’opération à confirmer.",
  "This exposure is removed.": "Cette exposition est retirée.",
  "Only a pending exposure for an existing TCP load balancer can be confirmed.":
    "Seule une exposition de répartiteur TCP existant en attente peut être confirmée.",
  "No pending operation matches this access point.":
    "Aucune opération en attente ne correspond à ce point d’accès.",
  "Provide a probe host and port for this exposure.":
    "Renseignez un hôte et un port de sonde pour cette exposition.",
  "Server not found.": "Serveur introuvable.",
  "Read-only import observation impossible.":
    "Observation import en lecture seule impossible.",
  "Invalid cursor.": "Curseur invalide.",
  "Check the address, port, and path.":
    "Vérifiez l’adresse, le port et le trajet.",
  "This address is forbidden or outside the allowed network.":
    "Cette adresse est interdite ou hors du réseau autorisé.",
  "This server already has an SSH connection.":
    "Ce serveur dispose déjà d’une connexion SSH.",
  "Select a verified, active bastion.":
    "Sélectionnez un bastion vérifié et actif.",
  "This server name is already in use.": "Ce nom de serveur est déjà utilisé.",
  "The host key and fingerprint do not match.":
    "La clé d’hôte et l’empreinte ne correspondent pas.",
  "Server access is disabled.": "L’accès au serveur est désactivé.",
  "SSH access is disabled for this server.":
    "L’accès SSH est désactivé pour ce serveur.",
  "Confirm the host key first.": "Confirmez d’abord la clé d’hôte.",
  "The state of this access does not allow this diagnostic.":
    "L’état de cet accès ne permet pas ce diagnostic.",
  "First verify the new key on an independent session.":
    "Vérifiez d’abord la nouvelle clé sur une session indépendante.",
  "A diagnostic is already running.": "Un diagnostic est déjà en cours.",
  "Diagnostic not found.": "Diagnostic introuvable.",
  "A verified connection with no active rotation is required.":
    "Une connexion vérifiée et sans rotation active est requise.",
  "A rotation already exists.": "Une rotation existe déjà.",
  "First confirm key removal on the server before regenerating access.":
    "Confirmez d’abord le retrait de la clé sur le serveur avant de régénérer l’accès.",
  "Finish the ongoing rotation before disabling this access.":
    "Terminez la rotation en cours avant de désactiver cet accès.",
  "Check the type, time zone, schedule, and backup retention.":
    "Vérifiez le type, le fuseau, l’horaire et la rétention de sauvegarde.",
  "This policy does not match the cluster engine.":
    "Cette politique ne correspond pas au moteur du cluster.",
  "This policy name already exists.": "Ce nom de politique existe déjà.",
  "Policy not found.": "Politique introuvable.",
  "Check the name, schedule, time, time zone, and backup retention.":
    "Vérifiez le nom, la planification, l’horaire, le fuseau et la rétention de sauvegarde.",
  "Invalid backup filter.": "Filtre de sauvegarde invalide.",
  "Invalid backup request.": "Demande de sauvegarde invalide.",
  "Backup policy not found.": "Politique de sauvegarde introuvable.",
  "The backup type does not match the policy.":
    "Le type de sauvegarde ne correspond pas à la politique.",
  "The cluster does not match the policy.":
    "Le cluster ne correspond pas à la politique.",
  "The destination does not match the policy.":
    "La destination ne correspond pas à la politique.",
  "Specify the backup type or a policy.":
    "Précisez le type de sauvegarde ou une politique.",
  "The Control Plane backup is not linked to any cluster.":
    "La sauvegarde du Control Plane n’est liée à aucun cluster.",
  "This backup requires a target cluster.":
    "Cette sauvegarde exige un cluster cible.",
  "Type incompatible with the cluster.": "Type incompatible avec le cluster.",
  "Backup not found.": "Sauvegarde introuvable.",
  "Invalid restore target.": "Cible de restauration invalide.",
  "The backup must be verified before restore.":
    "La sauvegarde doit être vérifiée avant restauration.",
  "Invalid restore request.": "Demande de restauration invalide.",
  "Verified backup required.": "Sauvegarde vérifiée requise.",
  "Invalid restore filter.": "Filtre de restauration invalide.",
  "Restore not found.": "Restauration introuvable.",
  "Invalid metrics filter.": "Filtre de mesures invalide.",
  "Invalid alerts filter.": "Filtre d’alertes invalide.",
  "Alert not found.": "Alerte introuvable.",
  "Invalid silence duration.": "Durée de silence invalide.",
  "This alert is already resolved.": "Cette alerte est déjà résolue.",
  "Check the intent, resource, and generation.":
    "Vérifiez l’intention, la ressource et la génération.",
  "Managing access points is restricted to administrators.":
    "La gestion des points d’accès est réservée aux administrateurs.",
  "This idempotency key has already been used with another request.":
    "Cette clé d’idempotence a déjà été utilisée avec une autre demande.",
  "This service has been removed.": "Ce service a été retiré.",
  "The service generation has changed. Create a new plan.":
    "La génération du service a changé. Créez un nouveau plan.",
  "This deployment name is already in use.":
    "Ce nom de déploiement est déjà utilisé.",
  "Select a server from this workspace.":
    "Sélectionnez un serveur de cet espace.",
  "The deployment template does not match the specification.":
    "Le modèle de déploiement ne correspond pas à la spécification.",
  "Unknown variable or secret for this template.":
    "Variable ou secret inconnu pour ce modèle.",
  "Deployment secrets are restricted to templates.":
    "Les secrets de déploiement sont réservés aux modèles.",
  "A deployment secret is missing or invalid for this template.":
    "Un secret de déploiement est introuvable ou invalide pour ce modèle.",
  "A deployment secret does not match its variable.":
    "Un secret de déploiement ne correspond pas à sa variable.",
  "Deployment not found.": "Déploiement introuvable.",
  "The cluster generation has changed. Create a new plan.":
    "La génération du cluster a changé. Créez un nouveau plan.",
  "A new cluster requires generation 1.":
    "Un nouveau cluster exige la génération 1.",
  "This cluster name is already in use.": "Ce nom de cluster est déjà utilisé.",
  "The cluster engine does not match the plan.":
    "Le moteur du cluster ne correspond pas au plan.",
  "Missing cluster specification.": "Spécification du cluster absente.",
  "Only custom settings can be changed from the configuration.":
    "Seuls les réglages personnalisés peuvent être modifiés depuis la configuration.",
  "Configuration reload is PostgreSQL-only.":
    "Le rechargement de configuration est propre à PostgreSQL.",
  "Manual Redis restart belongs to the inspected Sentinel recovery.":
    "Le redémarrage manuel Redis relève de la reprise Sentinel inspectée.",
  "The target member does not belong to this cluster.":
    "Le membre cible n’appartient pas à ce cluster.",
  "Idempotency key already used.": "Clé d’idempotence déjà utilisée.",
  "Check the fingerprint and plan generation.":
    "Vérifiez l’empreinte et la génération du plan.",
  "Invalid If-Match header.": "En-tête If-Match invalide.",
  "Plan not found.": "Plan introuvable.",
  "The plan no longer matches the resource or generation.":
    "Le plan ne correspond plus à la ressource ou à la génération.",
  "This plan has expired or was already applied. Create a new plan.":
    "Ce plan est expiré ou déjà appliqué. Créez un nouveau plan.",
  "The plan contains unmet prerequisites. Create a new plan.":
    "Le plan contient des prérequis non satisfaits. Créez un nouveau plan.",
  "Explicitly confirm the plan before applying it.":
    "Confirmez explicitement le plan avant de l’appliquer.",
  "An operation is already running for this resource.":
    "Une opération est déjà en cours pour cette ressource.",
  "This access plan was created before this revision. Create a new plan.":
    "Ce plan d’accès a été créé avant cette révision. Créez un nouveau plan.",
  "Corrupted plan.": "Plan corrompu.",
  "The generation has changed. Create a new plan.":
    "La génération a changé. Créez un nouveau plan.",
  "The target member no longer belongs to the cluster.":
    "Le membre cible n’appartient plus au cluster.",
  "The access point prerequisites have changed. Create a new plan.":
    "Les prérequis du point d’accès ont changé. Créez un nouveau plan.",
  "This port, name, or idempotency key is already in use.":
    "Ce port, ce nom ou cette clé d’idempotence est déjà utilisé.",
  "Check the name, type, CIDR, and allowed access points.":
    "Vérifiez le nom, le type, le CIDR et les points d’accès autorisés.",
  "This name or CIDR already exists in the workspace.":
    "Ce nom ou ce CIDR existe déjà dans l’espace.",
  "Network not found.": "Réseau introuvable.",
  "Check the network fields.": "Vérifiez les champs du réseau.",
  "This network name is already in use.": "Ce nom de réseau est déjà utilisé.",
  "Invalid deployments filter.": "Filtre de déploiements invalide.",
  "Idempotency-Key header required.": "En-tête Idempotency-Key requis.",
  "Deployment template not found.": "Modèle de déploiement introuvable.",
  "Check the template name, server, port, and variables.":
    "Vérifiez le nom, le serveur, le port et les variables du modèle.",
  "The deployment must be removed before it can be deleted from the list.":
    "Le déploiement doit être retiré avant d’être supprimé de la liste.",
  "Purge the retained volumes first before removing this deployment from the list.":
    "Purgez d’abord les volumes conservés avant de retirer ce déploiement de la liste.",
  "An operation is running or stuck on this deployment.":
    "Une opération est en cours ou bloquée sur ce déploiement.",
  "A volume purge is in progress for this deployment.":
    "Une purge de volumes est en cours pour ce déploiement.",
  "The deployment must be removed before its volumes can be purged.":
    "Le déploiement doit être retiré avant de purger ses volumes.",
  "Enter the exact deployment name to confirm the purge.":
    "Saisissez exactement le nom du déploiement pour confirmer la purge.",
  "A volume purge is already in progress for this deployment.":
    "Une purge de volumes est déjà en cours pour ce déploiement.",
  "No retained volume is inventoried for this deployment.":
    "Aucun volume conservé n’est inventorié pour ce déploiement.",
  "An inventoried volume is outside this deployment's scope.":
    "Un volume inventorié est hors du périmètre de ce déploiement.",
  "Idempotency-Key and If-Match headers required.":
    "En-têtes Idempotency-Key et If-Match requis.",
  "Invalid operations filter.": "Filtre d’opérations invalide.",
  "Operation not found.": "Opération introuvable.",
  "Let the access plan complete before scheduling removal or revision.":
    "Laissez aboutir le plan d’accès avant de planifier le retrait ou la révision.",
  "This operation is already finished.": "Cette opération est déjà terminée.",
  "Only a failed or stuck operation can be resumed.":
    "Seule une opération échouée ou bloquée peut être reprise.",
  "A remote inspection is required before any resume.":
    "Une inspection distante est requise avant toute reprise.",
  "A newer access generation exists.":
    "Une génération d’accès plus récente existe.",
  "This account does not use a local password.":
    "Ce compte n’utilise pas de mot de passe local.",
  "The current password is incorrect.": "Le mot de passe actuel est incorrect.",
  "The new password must differ from the current one.":
    "Le nouveau mot de passe doit être différent de l’actuel.",
  "Check the name, account, zone, and Cloudflare token.":
    "Vérifiez le nom, le compte, la zone et le jeton Cloudflare.",
  "This provider name already exists.": "Ce nom de fournisseur existe déjà.",
  "Provider not found.": "Fournisseur introuvable.",
  "Missing Cloudflare token.": "Jeton Cloudflare absent.",
  "Cloudflare token unavailable.": "Jeton Cloudflare indisponible.",
  "Invalid Cloudflare token.": "Jeton Cloudflare invalide.",
  "Read interrupted.": "Lecture interrompue.",
  "Unable to read usage.": "Impossible de lire l’utilisation.",
  "Invalid email alert configuration.":
    "Configuration des alertes e-mail invalide.",
  "The email alert configuration is incomplete.":
    "La configuration des alertes e-mail est incomplète.",
  "Invalid S3 configuration.": "Configuration S3 invalide.",
  "Unauthorized SQL statement.": "Instruction SQL non autorisée.",
  "Enter the exact cluster name to confirm deletion.":
    "Saisissez exactement le nom du cluster pour confirmer la suppression.",
  "Enter the exact cluster name to confirm removal.":
    "Saisissez exactement le nom du cluster pour confirmer le retrait.",
  "A recent verified redis_rdb backup is required before rotation.":
    "Une sauvegarde redis_rdb vérifiée récente est requise avant rotation.",
  "A recent verified pg_full backup is required before rotation.":
    "Une sauvegarde pg_full vérifiée récente est requise avant rotation.",
  "Replacement prerequisites not met.":
    "Prérequis du remplacement non satisfaits.",
  "Prerequisites not met.": "Prérequis non satisfaits.",
  "Placement change denied.": "Changement de placement refusé.",
  "Invalid profile.": "Profil invalide.",
  "The new password must be at least 12 characters long.":
    "Le nouveau mot de passe doit comporter au moins 12 caractères.",
};

export default messages;
