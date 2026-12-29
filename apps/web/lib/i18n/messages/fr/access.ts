const messages: Record<string, string> = {
  "PostgreSQL · Write": "PostgreSQL · Écriture",
  "PostgreSQL · Read": "PostgreSQL · Lecture",
  "Redis · Native Sentinel": "Redis · Sentinel natif",
  "Private administration": "Administration privée",
  "PgBouncer pool": "Pool PgBouncer",
  "PostgreSQL · PgBouncer pool": "PostgreSQL · Pool PgBouncer",
  "Lets you read and write on the PostgreSQL primary. After a failover, clients must reconnect to the new primary.":
    "Permet de lire et d’écrire sur le primaire PostgreSQL. Après une bascule, les clients doivent se reconnecter au nouveau primaire.",
  "Sends connections to replicas whose lag stays below the chosen threshold. Data may be slightly behind.":
    "Envoie les connexions aux réplicas dont le retard reste sous le seuil choisi. Les données peuvent être légèrement en retard.",
  "Reuses PostgreSQL connections to read and write. The pool relies on a proxy that can follow the primary.":
    "Réutilise les connexions PostgreSQL pour lire et écrire. Le pool s’appuie sur un proxy capable de suivre le primaire.",
  "Provides TLS addresses and the Sentinel group name so the Redis client can discover the primary.":
    "Fournit les adresses TLS et le nom du groupe Sentinel pour que le client Redis découvre le primaire.",
  "Gives direct member addresses for maintenance. A member's role may change after a failover.":
    "Donne les adresses directes des membres pour la maintenance. Le rôle d’un membre peut changer après une bascule.",
  "reads and writes on the primary. Choose it for an application with a single address or to read immediately after a write.":
    "lit et écrit sur le primaire. À choisir pour une application avec une seule adresse ou pour relire immédiatement après une écriture.",
  "uses replicas. Suitable for reports that tolerate slight lag. The application must explicitly use this address to send its reads.":
    "utilise les réplicas. Adaptée aux rapports qui tolèrent un léger retard. L’application doit utiliser cette adresse explicitement pour lui envoyer ses lectures.",
  "reuses connections to the primary. It allows reading and writing.":
    "réutilise les connexions vers le primaire. Il permet de lire et d’écrire.",
  "gives direct access to members for maintenance.":
    "donne un accès direct aux membres pour la maintenance.",
  "helps the Redis client find the primary after a failover.":
    "aide le client Redis à retrouver le primaire après une bascule.",
  "Which target should I choose?": "Quelle cible choisir ?",
  "The PostgreSQL connection returns to the pool after each transaction. Suitable for Prisma with prepared statements enabled.":
    "La connexion PostgreSQL retourne au pool après chaque transaction. Convient à Prisma avec les requêtes préparées activées.",
  "The PostgreSQL connection remains reserved for the client until it disconnects. Useful for temporary tables and session settings.":
    "La connexion PostgreSQL reste réservée au client jusqu’à sa déconnexion. Utile pour les tables temporaires et les réglages de session.",
  "Port used by your applications to connect over TLS. It must be free on each selected HAProxy server.":
    "Port utilisé par vos applications pour se connecter en TLS. Il doit être libre sur chaque serveur HAProxy sélectionné.",
  "Private HTTP port. The /ready route indicates whether the proxy has a PostgreSQL server that can accept connections.":
    "Port HTTP privé. La route /ready indique si le proxy dispose d’un serveur PostgreSQL qui peut recevoir les connexions.",
  "Port reserved for PgBouncer. HAProxy forwards the TLS connection there to the PostgreSQL primary.":
    "Port réservé à PgBouncer. HAProxy y transmet la connexion TLS jusqu’au primaire PostgreSQL.",
  "Above this threshold in bytes, a replica no longer receives new read connections.":
    "Au-delà de ce seuil en octets, un réplica ne reçoit plus de nouvelles connexions de lecture.",
  Available: "Disponible",
  Unavailable: "Indisponible",
  "Stale check": "Contrôle périmé",
  "To check": "À vérifier",
  Draft: "Brouillon",
  Active: "Actif",
  "Revision in progress": "Révision en cours",
  "Revision to check": "Révision à vérifier",
  Retired: "Retiré",
  "Proxy servers": "Serveurs proxy",
  "Choose the hosts that will receive the connections. Each server must be able to reach the cluster or upstream proxy on the private network.":
    "Choisissez les hôtes qui recevront les connexions. Chaque serveur doit pouvoir joindre le cluster ou le proxy amont sur le réseau privé.",
  selected: "sélectionné",
  "Search · {label}": "Rechercher · {label}",
  "Search by name or failure domain": "Rechercher par nom ou domaine de panne",
  "No server with a verified, active SSH connection.":
    "Aucun serveur avec une connexion SSH vérifiée et active.",
  "Open inventory": "Ouvrir l’inventaire",
  "No server matches this search.":
    "Aucun serveur ne correspond à cette recherche.",
  "No failure domain provided": "Domaine de panne non renseigné",
  "server already placed": "serveur déjà placé",
  "servers already placed": "serveurs déjà placés",
  "without an active, verified SSH connection.":
    "sans connexion SSH active et vérifiée.",
  "Remove from placement": "Retirer du placement",
  "If this server fails, this access point becomes unavailable. Place a second proxy in another failure domain.":
    "Si ce serveur tombe en panne, ce point d’accès devient indisponible. Placez un second proxy sur un autre domaine de panne.",
  "Selected servers share a failure domain. Spread the proxies across multiple domains to limit the impact of a common failure.":
    "Des serveurs sélectionnés partagent un domaine de panne. Répartissez les proxys entre plusieurs domaines pour limiter l’impact d’une panne commune.",
  "PgBouncer port": "Port PgBouncer",
  "TLS port used by applications connecting to the pool.":
    "Port TLS utilisé par les applications qui se connectent au pool.",
  "HTTP health port": "Port santé HTTP",
  "Private port for the /ready probe. It checks that the pool can reach PostgreSQL.":
    "Port privé de la sonde /ready. Elle vérifie que le pool peut joindre PostgreSQL.",
  "Pool limits and timeouts": "Limites et délais du pool",
  "Max clients": "Clients max",
  "Maximum number of application connections accepted by a PgBouncer process.":
    "Nombre maximal de connexions applicatives acceptées par un processus PgBouncer.",
  "Pool per database/role": "Pool par base/rôle",
  "Maximum number of PostgreSQL connections per database and role pair, on each PgBouncer server.":
    "Nombre maximal de connexions PostgreSQL par couple base et rôle, sur chaque serveur PgBouncer.",
  "Reserve per pool": "Réserve par pool",
  "Additional PostgreSQL connections that can be used when clients are waiting for a pool connection.":
    "Connexions PostgreSQL supplémentaires mobilisables quand les clients attendent une connexion du pool.",
  "Max prepared statements": "Requêtes préparées max",
  "Number of prepared statements tracked by PgBouncer. Keep a value greater than zero for Prisma in transaction mode.":
    "Nombre de requêtes préparées suivies par PgBouncer. Gardez une valeur supérieure à zéro pour Prisma en mode transaction.",
  "Connection timeout (s)": "Délai de connexion (s)",
  "Time allowed for PgBouncer to open a connection to PostgreSQL.":
    "Temps accordé à PgBouncer pour ouvrir une connexion vers PostgreSQL.",
  "Query timeout (s)": "Délai de requête (s)",
  "Maximum query execution time. Zero disables this limit.":
    "Temps maximal d’exécution d’une requête. Zéro désactive cette limite.",
  "Pool wait timeout (s)": "Attente du pool (s)",
  "Maximum time a client waits for a pool connection to become available.":
    "Temps maximal pendant lequel un client attend qu’une connexion du pool se libère.",
  "Idle in transaction timeout (s)": "Inactivité en transaction (s)",
  "Maximum idle time in an open transaction. Zero disables this limit.":
    "Temps maximal d’inactivité dans une transaction ouverte. Zéro désactive cette limite.",
  "{host}:{port} (external role-aware)": "{host}:{port} (externe rôle-aware)",
  "Edit {name}": "Modifier {name}",
  "New access point": "Nouveau point d’accès",
  Name: "Nom",
  "Access point identifier. Use 2 to 63 characters, starting with a lowercase letter. Only lowercase letters, digits and hyphens are accepted.":
    "Identifiant du point d’accès. Utilisez de 2 à 63 caractères, en commençant par une lettre minuscule. Seuls les lettres minuscules, chiffres et tirets sont acceptés.",
  "postgres-write": "postgres-ecriture",
  "Active cluster that clients must reach. The proposed targets depend on its engine.":
    "Cluster actif auquel les clients doivent accéder. Les cibles proposées dépendent de son moteur.",
  Target: "Cible",
  "Ports and routing": "Ports et routage",
  "PostgreSQL port": "Port PostgreSQL",
  "Health port": "Port santé",
  "PgBouncer upstream port": "Port amont PgBouncer",
  "Maximum lag (bytes)": "Retard maximal (octets)",
  "Allow fallback to the primary": "Autoriser le repli sur le primaire",
  "When no replica can serve reads, the primary takes over. Use a read-only SQL role to forbid writes.":
    "Quand aucun réplica ne peut servir les lectures, le primaire prend le relais. Utilisez un rôle SQL en lecture seule pour interdire les écritures.",
  "Pool destination": "Destination du pool",
  "HA upstream": "Amont HA",
  "Stable PostgreSQL address that PgBouncer opens its connections to. It must automatically follow the primary during a failover.":
    "Adresse PostgreSQL stable vers laquelle PgBouncer ouvre ses connexions. Elle doit suivre automatiquement le primaire lors d’une bascule.",
  "Cluster Pontria HAProxy": "HAProxy Pontria du cluster",
  "External HA access point": "Point d’accès HA externe",
  "Upstream HAProxy": "HAProxy amont",
  "Select a write access point from the same cluster with the PgBouncer-dedicated port. It must be active before deploying the pool.":
    "Sélectionnez un point d’accès d’écriture du même cluster équipé du port dédié à PgBouncer. Il doit être actif avant le déploiement du pool.",
  "No write HAProxy in this cluster has a PgBouncer port. Pair a proxy and a pool from the list, or use an external HA access point.":
    "Aucun HAProxy d’écriture de ce cluster ne dispose d’un port PgBouncer. Associez un proxy et un pool depuis la liste, ou utilisez un point d’accès HA externe.",
  "HA upstream host": "Hôte amont HA",
  "DNS name or address of the external write proxy, reachable from the PgBouncer servers.":
    "Nom DNS ou adresse du proxy d’écriture externe, joignable depuis les serveurs PgBouncer.",
  "Upstream port": "Port amont",
  "TCP port on which the external proxy relays encrypted PostgreSQL connections.":
    "Port TCP sur lequel le proxy externe relaie les connexions PostgreSQL chiffrées.",
  "This access point automatically detects the primary after a failover.":
    "Ce point d’accès détecte automatiquement le primaire après une bascule.",
  "PgBouncer configuration": "Configuration PgBouncer",
  "Pool mode": "Mode de pool",
  "Determines when a PostgreSQL connection is made available to other clients.":
    "Détermine quand une connexion PostgreSQL est remise à disposition des autres clients.",
  "PgBouncer servers": "Serveurs PgBouncer",
  "Addresses are retrieved from the cluster. No proxy server to select.":
    "Les adresses sont récupérées depuis le cluster. Aucun serveur proxy à sélectionner.",
  "Prepare plan": "Préparer le plan",
  "New HAProxy + PgBouncer chain": "Nouvelle chaîne HAProxy + PgBouncer",
  "Applications connect to PgBouncer. HAProxy routes pool connections to the PostgreSQL primary after each failover. Deploy HAProxy before PgBouncer.":
    "Les applications se connectent à PgBouncer. HAProxy dirige les connexions du pool vers le primaire PostgreSQL après chaque bascule. Déployez HAProxy avant PgBouncer.",
  "Chain prefix": "Préfixe de chaîne",
  "Pontria appends -write to the proxy name and -pool to the pool name.":
    "Pontria ajoute -write au nom du proxy et -pool au nom du pool.",
  "PostgreSQL cluster": "Cluster PostgreSQL",
  "Active cluster that HAProxy forwards connections to.":
    "Cluster actif auquel HAProxy transmet les connexions.",
  "HAProxy ports": "Ports HAProxy",
  "HAProxy client port": "Port client HAProxy",
  "HAProxy health port": "Port santé HAProxy",
  "HAProxy servers": "Serveurs HAProxy",
  "Create both linked drafts": "Créer les deux brouillons liés",
  "Sentinel group": "Groupe Sentinel",
  Upstream: "Amont",
  External: "Externe",
  "Connection budget": "Budget de connexions",
  "{remaining} available out of {max}": "{remaining} disponibles sur {max}",
  "{pooled} pooled · {direct} direct · {admin} admin":
    "{pooled} pool · {direct} directes · {admin} administration",
  "Connection addresses": "Adresses de connexion",
  "Download TLS authority": "Télécharger l’autorité TLS",
  "Addresses will be available after the access point is activated.":
    "Les adresses seront disponibles après l’activation du point d’accès.",
  "Copy the address of {name}": "Copier l’adresse de {name}",
  "HTTP probe · {port}/ready": "Sonde HTTP · {port}/ready",
  "Checked on {date}": "Contrôlé le {date}",
  "Connection guide": "Guide de connexion",
  "Copy psql command": "Copier la commande psql",
  "Use libpq 17+ with direct TLS negotiation. Configure the other proxy addresses in a compatible client for reconnection.":
    "Utilisez libpq 17+ avec négociation TLS directe. Configurez les autres adresses de proxy dans un client compatible pour la reconnexion.",
  "PgBouncer 1.26.2 client: TLS required and SCRAM. The HTTP health port checks a dedicated database and the allowed SHOW POOLS/STATS commands.":
    "Client PgBouncer 1.26.2 : TLS obligatoire et SCRAM. Le port santé HTTP vérifie une base dédiée et les commandes SHOW POOLS/STATS autorisées.",
  "Prisma 7.10.1: use transaction mode with max_prepared_statements > 0; the":
    "Prisma 7.10.1 : utilisez le mode transaction avec max_prepared_statements > 0 ; le paramètre",
  "parameter is no longer required starting with PgBouncer 1.21. Prisma migrations and session-state waits must go through the direct HAProxy endpoint (without pool) and a":
    "n’est plus requis à partir de PgBouncer 1.21. Les migrations Prisma et les attentes d’état de session doivent passer par l’endpoint direct HAProxy (sans pool) et une configuration",
  with: "avec",
  "to this endpoint.": "vers cet endpoint.",
  The: "Le pilote",
  "driver keeps a compatible named prepared statement in transaction mode thanks to max_prepared_statements; temporary tables and":
    "conserve un prepared statement nommé compatible en mode transaction grâce à max_prepared_statements ; les tables temporaires et",
  "persistent SET require session mode. Do not replay an ambiguous transaction after a failover.":
    "persistants exigent le mode session. Ne rejouez pas une transaction ambiguë après une bascule.",
  "In your Sentinel client, use the name":
    "Dans votre client Sentinel, utilisez le nom",
  ", the endpoints above and the cluster ACL credentials. Enable TLS and load this authority for Sentinel and Redis.":
    ", les endpoints ci-dessus et les identifiants ACL du cluster. Activez TLS et chargez cette autorité pour Sentinel et Redis.",
  "When to use each target": "Quand utiliser chaque cible",
  "Related exposures": "Expositions associées",
  "Open exposure": "Ouvrir l’exposition",
  "Access point management": "Gestion du point d’accès",
  "View operation": "Voir l’opération",
  "Configure placement": "Configurer le placement",
  "Edit placement and pool": "Modifier le placement et le pool",
  "Edit placement": "Modifier le placement",
  "Prepare activation": "Préparer l’activation",
  "Prepare retirement": "Préparer le retrait",
  "Configure proxies": "Configurer les proxys",
  "Deploys the access point configuration on the affected servers.":
    "Déploie la configuration du point d’accès sur les serveurs concernés.",
  "Verify proxies": "Vérifier les proxys",
  "Checks the proxies in the new placement before removing the old ones.":
    "Contrôle les proxys du nouveau placement avant de retirer les anciens.",
  "Confirm removal in the load balancer":
    "Confirmer le retrait dans le répartiteur",
  "The operation waits for you to remove the old addresses from the external load balancer and confirm the removal in Exposures.":
    "L’opération attend que vous retiriez les anciennes adresses du répartiteur externe et confirmiez le retrait dans Expositions.",
  "Remove old proxies": "Retirer les anciens proxys",
  "Stops proxies that are no longer part of the placement.":
    "Arrête les proxys qui ne font plus partie du placement.",
  "Refresh access point": "Actualiser le point d’accès",
  "Updates its state and the addresses displayed in Pontria.":
    "Met à jour son état et les adresses affichées dans Pontria.",
  "Access point step": "Étape du point d’accès",
  "Runs an action planned by the plan.":
    "Exécute une action prévue par le plan.",
  "Access points or exposures use this configuration. Check their dependencies before continuing.":
    "Des points d’accès ou des expositions utilisent cette configuration. Vérifiez leurs dépendances avant de continuer.",
  "One of the selected servers cannot be found. Check the placement.":
    "Un des serveurs sélectionnés est introuvable. Vérifiez le placement.",
  "The access point has changed. Refresh its page and prepare a new plan.":
    "Le point d’accès a changé. Actualisez sa fiche et préparez un nouveau plan.",
  "Check that the cluster and selected servers are ready, as well as the proxy configuration.":
    "Vérifiez que le cluster et les serveurs sélectionnés sont prêts, ainsi que la configuration du proxy.",
  "A requested port is already in use on a selected server.":
    "Un port demandé est déjà utilisé sur un serveur sélectionné.",
  "The requested configuration cannot be applied to this access point.":
    "La configuration demandée ne peut pas être appliquée à ce point d’accès.",
  "A prerequisite prevents applying this plan. Check the access point configuration.":
    "Un prérequis empêche l’application de ce plan. Vérifiez la configuration du point d’accès.",
  "This action is unavailable.": "Cette action est indisponible.",
  "List unavailable.": "Liste indisponible.",
  "Could not prepare plan.": "Préparation du plan impossible.",
  "Chain created: {upstream} and {pool}. Deploy HAProxy then PgBouncer.":
    "Chaîne créée : {upstream} et {pool}. Déployez le HAProxy puis le PgBouncer.",
  "Could not create chain.": "Création de la chaîne impossible.",
  "Access points": "Points d’accès",
  "Find the addresses used by your applications and manage their proxies.":
    "Retrouvez les adresses utilisées par vos applications et gérez leurs proxys.",
  "Add access point": "Ajouter un point d’accès",
  "Pair a proxy and a pool": "Associer un proxy et un pool",
  "An active cluster is required to create an access point.":
    "Un cluster actif est requis pour créer un point d’accès.",
  "Loading access points": "Chargement des points d’accès",
  "Plan review": "Revue du plan",
  "I confirm applying this plan to the target access point.":
    "Je confirme l’application de ce plan sur le point d’accès ciblé.",
  "Applying it will run the phases above on the target access point.":
    "L’application exécutera les phases ci-dessus sur le point d’accès ciblé.",
  "Fix the prerequisites to continue. Back keeps the form values.":
    "Corrigez les prérequis pour continuer. Retour conserve les valeurs du formulaire.",
  "Fix the prerequisites then prepare a new plan.":
    "Corrigez les prérequis puis préparez un nouveau plan.",
  "access points": "les points d’accès",
  "No access point": "Aucun point d’accès",
};

export default messages;
