const messages: Record<string, string> = {
  "Monitor Patroni + etcd PostgreSQL clusters, their quorum, replication and member health.":
    "Supervisez les clusters PostgreSQL Patroni + etcd, leur quorum, leur réplication et la santé de leurs membres.",
  "Trade-off between write availability and durability:":
    "Compromis entre disponibilité et durabilité des écritures :",
  "The number of synchronous standbys and the maximum lag refine the acknowledgement and promotion rule.":
    "Le nombre de standbys synchrones et le lag maximal affinent la règle d’acquittement et de promotion.",
  "Hardware fencing mode passed to Patroni:":
    "Mode de fencing matériel transmis à Patroni :",
  "None of these modes claims certified anti-split-brain protection in this version.":
    "Aucun de ces modes ne revendique une protection anti-split-brain certifiée dans cette version.",
  "the cluster must be ready and healthy (currently {status} / {health})":
    "le cluster doit être prêt et sain (actuellement {status} / {health})",
  "no primary server is identified": "aucun serveur principal n’est identifié",
  "target member {member} was not found":
    "le membre cible {member} est introuvable",
  "target member {member} must be a replica (observed role: {role})":
    "le membre cible {member} doit être un réplica (rôle observé : {role})",
  "in synchronous replication, Patroni only accepts a “sync_standby” candidate; {member} is observed as “{role}”":
    "en réplication synchrone, Patroni n’accepte qu’un candidat « sync_standby » ; {member} est observé comme « {role} »",
  "unknown role": "rôle inconnu",
  "Preflight blocked: {reasons}.": "Préflight bloqué : {reasons}.",
  "Blocking prerequisite must be fixed before applying.":
    "Prérequis bloquant à corriger avant application.",
  None: "Aucune",
  unknown: "inconnu",
  B: "o",
  KB: "Ko",
  MB: "Mo",
  Unknown: "Inconnue",
  Asynchronous: "Asynchrone",
  "Strict synchronous": "Synchrone strict",
  Synchronous: "Synchrone",
  "Max lag before promotion: {bytes}": "Lag max avant promotion : {bytes}",
  "1 synchronous standby · max lag {bytes}":
    "1 standby synchrone · lag max {bytes}",
  "{count} synchronous standbys · max lag {bytes}":
    "{count} standbys synchrones · lag max {bytes}",
  "Quorum not verified": "Quorum non vérifié",
  "Quorum lost": "Quorum perdu",
  "1 member": "1 membre",
  "{count} members": "{count} membres",
  "{engine} · {replication} · generation {generation}":
    "{engine} · {replication} · génération {generation}",
  "The cluster name must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores (63 characters max).":
    "Le nom du cluster doit commencer par une lettre minuscule et ne contenir que des minuscules, chiffres, tirets ou underscores (63 caractères max).",
  "Each PostgreSQL member name must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores.":
    "Chaque nom de membre PostgreSQL doit commencer par une lettre minuscule et ne contenir que des minuscules, chiffres, tirets ou underscores.",
  "PostgreSQL and Patroni ports must be integers between 1 and 65535 and differ for the same member.":
    "Les ports PostgreSQL et Patroni doivent être des entiers entre 1 et 65535 et différents pour un même membre.",
  "Select three distinct servers for the PostgreSQL members.":
    "Sélectionnez trois serveurs distincts pour les membres PostgreSQL.",
  "Each etcd voter name must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores.":
    "Chaque nom de votant etcd doit commencer par une lettre minuscule et ne contenir que des minuscules, chiffres, tirets ou underscores.",
  "etcd client and peer ports must be integers between 1 and 65535 and differ for the same voter.":
    "Les ports client et pair etcd doivent être des entiers entre 1 et 65535 et différents pour un même votant.",
  "Select three distinct servers for the etcd voters.":
    "Sélectionnez trois serveurs distincts pour les votants etcd.",
  "The number of synchronous standbys must be 1 or 2.":
    "Le nombre de standbys synchrones doit être 1 ou 2.",
  "The maximum lag before promotion must be a non-negative integer (in bytes).":
    "Le lag maximal avant promotion doit être un entier positif ou nul (en octets).",
  "CPU per member must be a positive number less than or equal to 64 (for example 0.5).":
    "Le CPU par membre doit être un nombre positif inférieur ou égal à 64 (par exemple 0.5).",
  "Memory per member (MiB) and disk per member (GiB) must be positive integers.":
    "La mémoire par membre (MiB) et le disque par membre (GiB) doivent être des entiers positifs.",
  "The database and owner role must be valid identifiers (lowercase letters, digits or underscores, starting with a letter) and not reserved.":
    "La base et le rôle propriétaire doivent être des identifiants valides (minuscules, chiffres ou underscores, commençant par une lettre) et non réservés.",
  "Choose a valid watchdog mode.": "Choisissez un mode de watchdog valide.",
  "Check the form fields before previewing the plan.":
    "Vérifiez les champs du formulaire avant de prévisualiser le plan.",
  "Cluster step": "Étape du cluster",
  "Technical step controlled by the plan.":
    "Étape technique contrôlée par le plan.",
  "Server {index}": "Serveur {index}",
  "Docker Engine and Compose are not available on a cluster server. Check the server diagnostic and restart the installation.":
    "Docker Engine et Compose ne sont pas disponibles sur un serveur du cluster. Vérifiez le diagnostic du serveur puis relancez l’installation.",
  "The operation could not complete.": "L’opération n’a pas pu aboutir.",
  "Incomplete failure domains: physical distribution of data members and etcd voters is only partially guaranteed.":
    "Domaines de panne incomplets : la répartition physique des membres data et des votants etcd n’est que partiellement garantie.",
  "The panel could not process the request.":
    "Le panneau n’a pas pu traiter la demande.",
  "PostgreSQL plan review": "Revue du plan PostgreSQL",
  "I confirm applying this plan to the target cluster.":
    "Je confirme l’application de ce plan sur le cluster ciblé.",
  "Applying will run the phases above on the target cluster.":
    "L’application exécutera les phases ci-dessus sur le cluster ciblé.",
  "Confirmation is disabled while blocking prerequisites exist. Back returns you to the form with your values kept.":
    "La confirmation est désactivée tant que des prérequis bloquants existent. Retour vous ramène au formulaire avec vos valeurs conservées.",
  " on {target}": " sur {target}",
  "phase “{title}”": "la phase « {title} »",
  "the operation": "l’opération",
  "Operation queued.": "Opération mise en file d’attente.",
  "Operation resumed: it has been requeued.":
    "Opération relancée : elle est remise en file d’attente.",
  "Operation stop requested.": "Arrêt de l’opération demandé.",
  "Operator approval required to continue the operation.":
    "Validation par un opérateur requise pour poursuivre l’opération.",
  "Operation running.": "Opération en cours d’exécution.",
  "Operation completed successfully.": "Opération terminée avec succès.",
  "The operation failed: {detail}": "L’opération a échoué : {detail}",
  "The operation failed.": "L’opération a échoué.",
  "Operation canceled.": "Opération annulée.",
  "Operation interrupted: remote inspection is required.":
    "Opération interrompue : une inspection distante est nécessaire.",
  "Operation waiting for operator action.":
    "Opération en attente d’une action de l’opérateur.",
  "Operation waiting to reconnect to the server.":
    "Opération en attente de reconnexion au serveur.",
  "Operation state updated.": "État de l’opération mis à jour.",
  "Retry ({attempt}) of {phase}{suffix}.":
    "Nouvelle tentative ({attempt}) de {phase}{suffix}.",
  "Starting {phase}{suffix}.": "Démarrage de {phase}{suffix}.",
  "Phase “{title}” completed{suffix}.": "Phase « {title} » terminée{suffix}.",
  "Step completed{suffix}.": "Étape terminée{suffix}.",
  "Failure of {phase}{suffix}: {detail}": "Échec de {phase}{suffix} : {detail}",
  "Failure of {phase}{suffix}.": "Échec de {phase}{suffix}.",
  "Uncertain result for {phase}{suffix}. Remote inspection is required.":
    "Résultat incertain pour {phase}{suffix}. Une inspection distante est nécessaire.",
  "Remote inspection paused after several attempts for {phase}{suffix}. Restart the inspection or stop the operation.":
    "Inspection distante en pause après plusieurs tentatives pour {phase}{suffix}. Relancez l’inspection ou arrêtez l’opération.",
  "Remote inspection in progress for {phase}{suffix}.":
    "Inspection distante en cours pour {phase}{suffix}.",
  "Inspection confirmed: {phase}{suffix} is complete.":
    "Inspection confirmée : {phase}{suffix} est terminée.",
  "Inspection confirmed: observed state matches for {phase}{suffix}.":
    "Inspection confirmée : l’état observé est conforme pour {phase}{suffix}.",
  "Inspection confirmed for {phase}{suffix}.":
    "Inspection confirmée pour {phase}{suffix}.",
  "The phase “{title}”": "La phase « {title} »",
  "The step": "L’étape",
  "Inspection confirmed: the action had not been applied. {subject}{suffix} will be replayed.":
    "Inspection confirmée : l’action n’avait pas été appliquée. {subject}{suffix} sera rejouée.",
  "Inspection: the state is not compliant yet. {subject}{suffix} will be checked again.":
    "Inspection : l’état n’est pas encore conforme. {subject}{suffix} sera vérifiée à nouveau.",
  "Inspection complete: {phase}{suffix} will be resumed.":
    "Inspection terminée : {phase}{suffix} va être reprise.",
  "Resource observation complete: status {status}.":
    "Observation de la ressource terminée : état {status}.",
  "Resource observation complete.": "Observation de la ressource terminée.",
  "Operation in progress": "Opération en cours",
  "Step in progress": "Étape en cours",
  "Could not stop the operation.": "Arrêt de l’opération impossible.",
  "Could not resume the operation.": "Reprise de l’opération impossible.",
  Operation: "Opération",
  "Cluster installation": "Installation du cluster",
  "Operation tracking": "Suivi de l’opération",
  "· {done}/{total} steps completed": "· {done}/{total} étapes terminées",
  "· Started on {date}": "· Démarrée le {date}",
  "· Finished on {date}": "· Terminée le {date}",
  "Operation interrupted": "Opération interrompue",
  "The operation did not complete": "L’opération n’a pas abouti",
  "Fix the cause shown above, then restart the operation.":
    "Corrigez la cause indiquée ci-dessus, puis relancez l’opération.",
  "Remote inspection in progress": "Inspection distante en cours",
  "A step result is uncertain. The worker checks the server's actual state before any resume.":
    "Le résultat d’une étape est incertain. Le worker vérifie l’état réel du serveur avant toute reprise.",
  "Remote inspection required": "Inspection distante requise",
  "Automatic inspection could not complete. Check the server's SSH access then restart the inspection, or stop the operation.":
    "L’inspection automatique n’a pas pu aboutir. Vérifiez l’accès SSH du serveur puis relancez l’inspection, ou arrêtez l’opération.",
  "Stop requested": "Arrêt demandé",
  "The operation stops after the current step. Steps not executed will be skipped.":
    "L’opération s’arrête après l’étape en cours. Les étapes non exécutées seront ignorées.",
  "No steps recorded.": "Aucune étape enregistrée.",
  "Operation progress": "Progression de l’opération",
  "{done} of {total} steps completed": "{done} étapes sur {total} terminées",
  Log: "Journal",
  "Last 200 lines": "200 dernières lignes",
  "1 line": "1 ligne",
  "{count} lines": "{count} lignes",
  "Follow log": "Suivre le journal",
  "Copy log": "Copier le journal",
  "Live stream reconnecting; operation tracking continues automatically.":
    "Flux temps réel en reconnexion ; le suivi de l’opération continue automatiquement.",
  "Loading log…": "Chargement du journal…",
  "Log temporarily unavailable. Operation tracking continues automatically.":
    "Journal momentanément indisponible. Le suivi de l’opération continue automatiquement.",
  "No lines recorded yet.": "Aucune ligne enregistrée pour le moment.",
  "Operation log": "Journal de l’opération",
  "Loading operation…": "Chargement de l’opération…",
  "Action failed": "Action impossible",
  "Restart inspection": "Relancer l’inspection",
  "Restart installation": "Relancer l’installation",
  "Resume operation": "Reprendre l’opération",
  "Stop operation": "Arrêter l’opération",
  "Could not prepare the plan.": "Plan impossible.",
  "New PostgreSQL HA cluster": "Nouveau cluster PostgreSQL HA",
  "Three verified servers required": "Trois serveurs vérifiés requis",
  "Three verified servers are required. Entered failure domains serve as warnings for HA distribution.":
    "Trois serveurs vérifiés sont requis. Les domaines de panne renseignés servent d’avertissement pour la répartition HA.",
  "Define replication, placement of the three Patroni members and three etcd voters, then preview the plan before applying.":
    "Définissez la réplication, le placement des trois membres Patroni et des trois votants etcd, puis prévisualisez le plan avant application.",
  "Unique name in this workspace, lowercase (letters, digits, hyphens and underscores, 63 characters max). It identifies the cluster, its Docker volumes and secrets.":
    "Nom unique dans cet espace, en minuscules (lettres, chiffres, tirets et underscores, 63 caractères max). Il identifie le cluster, ses volumes Docker et ses secrets.",
  "Cluster name": "Nom du cluster",
  "Replication policy": "Politique de réplication",
  "Available (asynchronous)": "Disponible (asynchrone)",
  "Balanced (sync)": "Équilibré (sync)",
  "Durability first (strict)": "Durabilité prioritaire (strict)",
  "Number of synchronous replicas whose acknowledgement is expected in synchronous mode (1 or 2). Ignored in asynchronous mode.":
    "Nombre de réplicas synchrones dont l’acquittement est attendu en mode synchrone (1 ou 2). Ignoré en mode asynchrone.",
  "Synchronous standbys": "Standbys synchrones",
  "Maximum gap (in bytes) tolerated before promoting a replica during a failover.":
    "Écart maximal (en octets) toléré avant qu’un réplica ne soit promu lors d’un failover.",
  "Max lag before promotion (bytes)": "Lag max avant promotion (octets)",
  "PostgreSQL data placement": "Placement des données PostgreSQL",
  "Verified server hosting this member's PostgreSQL/Patroni container. A server can host only one data member of the cluster; ports must remain free on the host.":
    "Serveur vérifié qui héberge le conteneur PostgreSQL/Patroni de ce membre. Un serveur ne peut porter qu’un seul membre data du cluster ; les ports doivent rester libres sur l’hôte.",
  "Data server {index}": "Serveur data {index}",
  Select: "Sélectionner",
  "Stable Patroni member name (lowercase letters, digits, hyphens and underscores, starting with a letter). It identifies volumes and topology and must not change after creation.":
    "Nom stable du membre dans Patroni (minuscules, chiffres, tirets et underscores, commençant par une lettre). Il identifie les volumes et la topologie et ne doit pas changer après création.",
  "Member name": "Nom du membre",
  "TCP port listened on by PostgreSQL on this server (5432 by default). It must be free on the host and differ from other reserved cluster ports.":
    "Port TCP écouté par PostgreSQL sur ce serveur (5432 par défaut). Il doit être libre sur l’hôte et différer des autres ports réservés du cluster.",
  "PostgreSQL port": "Port PostgreSQL",
  "Patroni REST API TCP port (8008 by default), used for observations, restarts and switchovers. It must differ from the PostgreSQL port and remain free on the host.":
    "Port TCP de l’API REST Patroni (8008 par défaut), utilisé pour les observations, redémarrages et switchovers. Il doit différer du port PostgreSQL et rester libre sur l’hôte.",
  "Patroni port": "Port Patroni",
  "etcd (DCS) placement": "Placement etcd (DCS)",
  "Verified server hosting this etcd voter. A server can host only one etcd voter of the cluster; it can also host a PostgreSQL member if ports differ. All three voters must remain reachable to maintain quorum.":
    "Serveur vérifié qui héberge ce votant etcd. Un serveur ne peut porter qu’un seul votant etcd du cluster ; il peut aussi héberger un membre PostgreSQL si les ports diffèrent. Les trois votants doivent rester joignables pour maintenir le quorum.",
  "etcd server {index}": "Serveur etcd {index}",
  "Stable voter name in the etcd cluster (lowercase letters, digits, hyphens and underscores, starting with a letter). It identifies the DCS consensus member.":
    "Nom stable du votant dans le cluster etcd (minuscules, chiffres, tirets et underscores, commençant par une lettre). Il identifie le membre du consensus DCS.",
  "Voter name": "Nom du votant",
  "etcd client TCP port (2379 by default), used by Patroni to read and write the DCS. It must differ from the peer port and remain free on the host.":
    "Port TCP client d’etcd (2379 par défaut), utilisé par Patroni pour lire et écrire le DCS. Il doit différer du port pair et rester libre sur l’hôte.",
  "etcd client port": "Port client etcd",
  "etcd voter communication TCP port (2380 by default). It must differ from the client port and not collide with PostgreSQL ports on the same server.":
    "Port TCP de communication entre votants etcd (2380 par défaut). Il doit différer du port client et ne pas entrer en collision avec les ports PostgreSQL du même serveur.",
  "etcd peer port": "Port pair etcd",
  "Auto (uncertified)": "Auto (non certifié)",
  "Required (blocks if not validated)": "Required (bloquant si non validé)",
  "Memory limit for each member's PostgreSQL container (768 MiB by default). Size according to shared_buffers and application load.":
    "Limite mémoire du conteneur PostgreSQL de chaque membre (768 MiB par défaut). À dimensionner selon shared_buffers et la charge applicative.",
  "Memory per member (MiB)": "Mémoire par membre (MiB)",
  "CPU limit for each member's PostgreSQL container (1.5 CPU by default), expressed as a number of cores.":
    "Limite CPU du conteneur PostgreSQL de chaque membre (1,5 CPU par défaut), exprimée en nombre de cœurs.",
  "CPU per member": "CPU par membre",
  "Disk capacity reserved for each member's data (10 GiB by default). Docker volumes are preserved between lifecycles.":
    "Capacité disque réservée aux données de chaque membre (10 GiB par défaut). Les volumes Docker sont conservés entre les cycles de vie.",
  "Disk per member (GiB)": "Disque par membre (GiB)",
  "Optional: name of the database created after cluster bootstrap. Also fill in the owner role for the database to be created.":
    "Facultatif : nom de la base créée après le bootstrap du cluster. Renseignez aussi le rôle propriétaire pour que la base soit créée.",
  "Application database (optional)": "Base applicative (facultatif)",
  "Optional: PostgreSQL role owning the application database. Its password is generated and stored encrypted, never exposed in plans.":
    "Facultatif : rôle PostgreSQL propriétaire de la base applicative. Son mot de passe est généré et stocké chiffré, jamais exposé dans les plans.",
  "Owner role (optional)": "Rôle propriétaire (facultatif)",
  "Could not preview": "Prévisualisation impossible",
  "Preview plan": "Prévisualiser le plan",
  Cancel: "Annuler",
  "Loading clusters": "Chargement des clusters",
  "Loading clusters…": "Chargement des clusters…",
  "Loading cluster…": "Chargement du cluster…",
  "Search · PostgreSQL clusters": "Rechercher · les clusters PostgreSQL",
  "Search for a cluster, server or role":
    "Rechercher un cluster, un serveur, un rôle",
  "PostgreSQL clusters": "Clusters PostgreSQL",
  Status: "Statut",
  Replication: "Réplication",
  "etcd quorum": "Quorum etcd",
  Generation: "Génération",
  "Last observation": "Dernière observation",
  "Durability first": "Durabilité prioritaire",
  "No results": "Aucun résultat",
  "Try another name, server or role.":
    "Essayez un autre nom, un serveur ou un rôle.",
  "No members observed.": "Aucun membre observé.",
  "PostgreSQL members · {name}": "Membres PostgreSQL · {name}",
  Member: "Membre",
  Role: "Rôle",
  Host: "Hôte",
  "Observed {date}": "Observé {date}",
  Restart: "Redémarrage",
  "No etcd voters observed.": "Aucun votant etcd observé.",
  "etcd voters · {name}": "Votants etcd · {name}",
  Voter: "Votant",
  Server: "Serveur",
  "No declared specification for this cluster.":
    "Aucune spécification déclarée pour ce cluster.",
  "Blocks until fencing is validated.":
    "Bloquant tant que le fencing n’est pas validé.",
  "TLS encryption": "Chiffrement TLS",
  Enabled: "Activée",
  Disabled: "Désactivé",
  "Resources per member": "Ressources par membre",
  "Application databases": "Bases applicatives",
  "· owner": "· propriétaire",
  "PostgreSQL placement": "Placement PostgreSQL",
  "PostgreSQL placement · {name}": "Placement PostgreSQL · {name}",
  "etcd placement": "Placement etcd",
  "etcd placement · {name}": "Placement etcd · {name}",
  "Could not delete the cluster.": "Suppression du cluster impossible.",
  "Delete cluster": "Supprimer le cluster",
  "Cluster deleted": "Cluster supprimé",
  "Containers, data volumes and port reservations have been deleted.":
    "Les conteneurs, les volumes de données et les réservations de ports ont été supprimés.",
  "The cluster is retired and its volumes are still kept. Delete them permanently: this action is irreversible.":
    "Le cluster est retiré et ses volumes sont encore conservés. Supprime-les définitivement : cette action est irréversible.",
  "Permanently delete the cluster: stop its containers, delete its data volumes and release its ports. This action is irreversible.":
    "Supprime définitivement le cluster : arrête ses conteneurs, supprime ses volumes de données et libère ses ports. Cette action est irréversible.",
  "Installation incomplete": "Installation non finalisée",
  "Any residual containers and volumes will be deleted. No backup is required.":
    "Les conteneurs et volumes résiduels éventuels seront supprimés. Aucune sauvegarde n’est requise.",
  "Could not delete": "Suppression impossible",
  "Deletion failed": "Suppression échouée",
  "The deletion task did not complete.":
    "La tâche de suppression n’a pas abouti.",
  "Deletion in progress": "Suppression en cours",
  "Containers are being stopped and volumes deleted. The page will update when finished.":
    "Les conteneurs sont arrêtés et les volumes sont supprimés. La fiche se mettra à jour à la fin.",
  "Cluster deletion confirmation": "Confirmation de suppression du cluster",
  "Enter {name}": "Saisir {name}",
  "Delete permanently": "Supprimer définitivement",
  "Observed generation {generation}": "Génération observée {generation}",
  "Cluster status": "État du cluster",
  "Primary server": "Serveur principal",
  "PostgreSQL members": "Membres PostgreSQL",
  "etcd voters": "Votants etcd",
  "Declared configuration": "Configuration déclarée",
  "Clusters unavailable.": "Clusters indisponibles.",
  "Could not load servers.": "Impossible de charger les serveurs.",
  "Could not prepare the action plan.": "Plan d’action impossible.",
  Refresh: "Actualiser",
  "Close wizard": "Fermer l’assistant",
  "New PostgreSQL cluster": "Nouveau cluster PostgreSQL",
  Overview: "Vue d’ensemble",
  "Databases and access": "Bases et accès",
  "Danger zone": "Zone de danger",
  "Loading servers": "Chargement des serveurs",
  "Loading servers…": "Chargement des serveurs…",
  "Servers unavailable": "Serveurs indisponibles",
  "PostgreSQL cluster unavailable": "Cluster PostgreSQL indisponible",
  "PostgreSQL clusters unavailable": "Clusters PostgreSQL indisponibles",
  "Try again": "Réessayer",
  "Cluster not found": "Cluster introuvable",
  "This cluster no longer exists in this workspace or the address is incorrect.":
    "Ce cluster n’existe plus dans cet espace ou l’adresse est incorrecte.",
  "No PostgreSQL cluster": "Aucun cluster PostgreSQL",
  "Create a Patroni + etcd cluster to spread data and consensus across three verified servers.":
    "Créez un cluster Patroni + etcd pour répartir les données et le consensus sur trois serveurs vérifiés.",
  "Restricted access": "Accès réservé",
  "The danger zone is reserved for administrators.":
    "La zone de danger est réservée aux administrateurs.",
  "This action is unavailable.": "Cette action est indisponible.",
  "Action failed.": "Action impossible.",
  "Replica add plan preview ready.":
    "Prévisualisation du plan d’ajout de réplica prête.",
  "Replica removal plan preview ready.":
    "Prévisualisation du plan de retrait de réplica prête.",
  "Internal credentials rotation staged.":
    "Rotation des identifiants internes préparée.",
  "Internal credentials rotation queued for apply.":
    "Application de la rotation des identifiants internes mise en file.",
  "PKI rotation queued.": "Rotation PKI mise en file.",
  "Cluster maintenance failed": "Maintenance du cluster impossible",
  "PostgreSQL topology": "Topologie PostgreSQL",
  "Add a fourth replica or remove a non-primary replica. Any change produces a plan to preview and apply.":
    "Ajoutez un quatrième réplica ou retirez un réplica non primaire. Toute modification produit un plan à prévisualiser et appliquer.",
  "Add replica": "Ajouter un réplica",
  "Replica server": "Serveur du réplica",
  "Preview add": "Prévisualiser l’ajout",
  "Remove replica": "Retirer un réplica",
  "Replica to remove": "Réplica à retirer",
  "Select a replica": "Sélectionner un réplica",
  "Preview removal": "Prévisualiser le retrait",
  "Removal requires a recent verified backup and keeps the former member's data volume.":
    "Le retrait exige une sauvegarde vérifiée récente et conserve le volume de données de l’ancien membre.",
  "Internal credentials rotation": "Rotation des identifiants internes",
  "Two-step rotation with exact name confirmation and a recent verified backup. Containers are restarted in a rolling fashion, primary last.":
    "Rotation en deux temps avec confirmation par nom exact et sauvegarde vérifiée récente. Les conteneurs sont redémarrés en roulant, primaire en dernier.",
  "Rotation pending apply": "Rotation en attente d’application",
  "Staged targets: {targets}.": "Cibles préparées : {targets}.",
  all: "toutes",
  "Since {date}.": "Depuis le {date}.",
  "Targets to stage": "Cibles à préparer",
  "Cluster name confirmation": "Confirmation du nom du cluster",
  "Stage rotation": "Préparer la rotation",
  "Apply rotation": "Appliquer la rotation",
  "Refresh status": "Actualiser l’état",
  "PKI rotation": "Rotation PKI",
  "Replaces the CA and node certificates in three overlapping steps, with rolling restart. Use only for clusters whose CA or certificates need renewal.":
    "Remplace la CA et les certificats des nœuds en trois étapes chevauchantes, avec redémarrage roulant. À réserver aux clusters dont la CA ou les certificats doivent être renouvelés.",
  "Reason (optional)": "Raison (facultative)",
  "Annual renewal": "Renouvellement annuel",
  "Start PKI rotation": "Lancer la rotation PKI",
  "No replica acknowledgement is expected: writes remain available, but confirmed writes may be lost during a failover.":
    "Aucun acquittement de réplica n’est attendu : les écritures restent disponibles, mais des écritures confirmées peuvent être perdues lors d’un failover.",
  "the primary commits without waiting for a replica. On failover, unreplicated writes may be lost (non-zero RPO).":
    "le primaire valide sans attendre de réplica. En cas de bascule, les écritures non répliquées peuvent être perdues (RPO non nul).",
  "Patroni waits for acknowledgement from the configured number of synchronous standbys; it may fall back to asynchronous if no standby is eligible.":
    "Patroni attend l’acquittement du nombre de standbys synchrones configuré ; il peut repasser en asynchrone si aucun standby n’est éligible.",
  "writes wait for the configured synchronous standbys. If no standby is eligible, Patroni may fall back to asynchronous, with loss risk limited to the lag.":
    "les écritures attendent les standbys synchrones configurés. Si aucun standby n’est éligible, Patroni peut repasser en asynchrone, avec un risque de perte limité au lag.",
  "Writes block while no eligible synchronous standby has acknowledged: no silent loss, reduced availability if replicas are missing.":
    "Les écritures bloquent tant qu’aucun standby synchrone éligible n’a acquitté : aucune perte silencieuse, disponibilité réduite si les réplicas manquent.",
  "without an eligible synchronous standby, writes block instead of falling back to asynchronous. No confirmed write is silently lost, at the cost of reduced availability.":
    "sans standby synchrone éligible, les écritures bloquent au lieu de passer en asynchrone. Aucune écriture confirmée n’est perdue silencieusement, au prix d’une disponibilité réduite.",
  "profile without anti-split-brain certification; no dedicated hardware validation is required.":
    "profil sans certification anti-split-brain ; aucune validation matérielle dédiée n’est exigée.",
  "hardware watchdog is disabled; no automatic fencing is expected.":
    "le watchdog matériel est désactivé ; aucun fencing automatique n’est attendu.",
  "requires a validated hardware watchdog; preflight blocks until fencing is certified on the hosts.":
    "exige un watchdog matériel validé ; le préflight bloque tant que le fencing n’est pas certifié sur les hôtes.",
  "The plan request is invalid. Restart preparing the action.":
    "La demande du plan est invalide. Relancez la préparation de l’action.",
  "Authentication is required to apply this plan.":
    "Une authentification est requise pour appliquer ce plan.",
  "Your role does not allow this action.":
    "Votre rôle ne permet pas cette action.",
  "A resource referenced by the plan was not found.":
    "Une ressource référencée par le plan est introuvable.",
  "A conflict prevents applying: name already in use, operation in progress or resource modified.":
    "Un conflit empêche l’application : nom déjà utilisé, opération en cours ou ressource modifiée.",
  "Too many close requests. Try again in a moment.":
    "Trop de demandes rapprochées. Réessayez dans un instant.",
  "The required service is temporarily unavailable.":
    "Le service requis est momentanément indisponible.",
  "Unmet prerequisites: check server status, Docker and Compose, the target member and, in synchronous replication, synchronous standby eligibility.":
    "Prérequis non satisfaits : vérifiez l’état des serveurs, Docker et Compose, le membre ciblé et, en réplication synchrone, l’éligibilité du standby synchrone.",
  "A cluster server is unreachable over SSH. Check its diagnostic then restart the preview.":
    "Un serveur du cluster est injoignable en SSH. Vérifiez son diagnostic puis relancez la prévisualisation.",
  "The SSH host key is not yet verified on a server.":
    "La clé d’hôte SSH n’est pas encore vérifiée sur un serveur.",
  "The SSH host key changed: verify the host before continuing.":
    "La clé d’hôte SSH a changé : vérifiez l’hôte avant de continuer.",
  "SSH authentication refused on a cluster server.":
    "Authentification SSH refusée sur un serveur du cluster.",
  "The SSH account lacks required permissions on a server.":
    "Le compte SSH n’a pas les permissions nécessaires sur un serveur.",
  "Remote state could not be confirmed; an inspection is required.":
    "L’état distant n’a pas pu être confirmé ; une inspection est requise.",
  "A port required by the plan is already reserved or in use on a server. Free the port or choose another port.":
    "Un port requis par le plan est déjà réservé ou occupé sur un serveur. Libérez le port ou choisissez un autre port.",
  "etcd quorum lost or insufficient: restore quorum before any switchover.":
    "Quorum etcd perdu ou insuffisant : rétablissez le quorum avant toute bascule.",
  "Member roles are ambiguous (multiple primaries or no identifiable primary).":
    "Le rôle des membres est ambigu (plusieurs primaires ou aucun primaire identifiable).",
  "A recent verified backup is required before this change.":
    "Une sauvegarde vérifiée récente est requise avant cette modification.",
  "The plan no longer matches the current generation. Restart preparing.":
    "Le plan ne correspond plus à la génération actuelle. Relancez la préparation.",
  "This topology change is not supported by this plan.":
    "Cette modification de topologie n’est pas prise en charge par ce plan.",
  "A certificate or TLS configuration is invalid.":
    "Un certificat ou une configuration TLS est invalide.",
  "Drift detected between declared state and observed state.":
    "Une dérive a été détectée entre l’état déclaré et l’état observé.",
  "Stage files": "Préparer les fichiers",
  "Sending Patroni, etcd, TLS and pgBackRest configuration to the servers.":
    "Envoi de la configuration Patroni, etcd, TLS et pgBackRest sur les serveurs.",
  "Validate configuration": "Valider la configuration",
  "Checking files and Docker Compose configuration before startup.":
    "Contrôle des fichiers et de la configuration Docker Compose avant démarrage.",
  "Start nodes": "Démarrer les nœuds",
  "Creating containers and starting PostgreSQL, Patroni and etcd services.":
    "Création des conteneurs et démarrage des services PostgreSQL, Patroni et etcd.",
  "Observe cluster": "Observer le cluster",
  "Waiting for a single primary, etcd quorum and streaming replicas.":
    "Attente d’un primaire unique, du quorum etcd et des réplicas en streaming.",
  "Provision databases": "Provisionner les bases",
  "Creating declared roles and application databases, then initializing pgBackRest.":
    "Création des rôles et bases applicatives déclarés, puis initialisation de pgBackRest.",
  "Switch primary": "Basculer le primaire",
  "Planned switchover to the target replica via the native Patroni API.":
    "Switchover planifié vers le réplica cible via l’API Patroni native.",
  "Restart member": "Redémarrer le membre",
  "Controlled restart of the target member via the Patroni API.":
    "Redémarrage contrôlé du membre cible via l’API Patroni.",
  "Apply configuration": "Appliquer la configuration",
  "Validating and applying custom settings, then controlled reload of members.":
    "Validation et application des réglages personnalisés, puis rechargement contrôlé des membres.",
  "Reload configuration": "Recharger la configuration",
  "Reloading PostgreSQL configuration on all members via the Patroni API.":
    "Rechargement de la configuration PostgreSQL sur tous les membres via l’API Patroni.",
  "Prepare operation": "Préparer l’opération",
  "Initial check of plan parameters.":
    "Vérification initiale des paramètres du plan.",
  Superuser: "Superutilisateur",
  "Patroni REST": "REST Patroni",
  Health: "Santé",
  Backup: "Sauvegarde",
  Replica: "Réplica",
  "Sentinel node": "Nœud Sentinel",
};

export default messages;
