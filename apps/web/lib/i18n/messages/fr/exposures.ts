const messages: Record<string, string> = {
  Private: "Privé",
  "Existing TCP load balancer": "Répartiteur TCP existant",
  "Cloudflare LB": "LB Cloudflare",
  "Floating IP": "IP flottante",
  Draft: "Brouillon",
  "Configured, unverified": "Configuré, non vérifié",
  Verified: "Vérifié",
  Degraded: "Dégradé",
  Retired: "Retiré",
  Available: "Disponible",
  Unavailable: "Indisponible",
  "Stale check": "Contrôle périmé",
  "Needs checking": "À vérifier",
  "This action is unavailable.": "Cette action est indisponible.",
  "You declare the entry address of a load balancer you administer. Once configured, it sends new connections to an available proxy if another one goes down.":
    "Vous déclarez l’adresse d’entrée d’un répartiteur que vous administrez. Une fois configuré, il envoie les nouvelles connexions vers un proxy disponible si un autre tombe.",
  "You declare the hostname of a Cloudflare LB. Once configured, it sends new connections to an available proxy if another one goes down.":
    "Vous déclarez le nom d’hôte d’un LB Cloudflare. Une fois configuré, il envoie les nouvelles connexions vers un proxy disponible si un autre tombe.",
  "You declare a floating IP. Your network or hosting provider must allow it to move from one proxy to another.":
    "Vous déclarez une IP flottante. Votre réseau ou votre hébergeur doit permettre son déplacement d’un proxy à l’autre.",
  "Address used by applications": "Adresse utilisée par les applications",
  "Example: pg-prod.db.dev.test. Applications do not use a proxy's address. Proxies are configured behind the load balancer.":
    "Exemple : pg-prod.db.dev.test. Les applications n’utilisent pas l’adresse d’un proxy. Les proxys se configurent derrière le répartiteur.",
  "Enter the DNS name or entry IP of the load balancer. A single address is enough, even with several proxies behind it.":
    "Saisissez le nom DNS ou l’IP d’entrée du répartiteur. Une seule adresse suffit, même avec plusieurs proxys derrière.",
  "Example: db.example.com. This is the hostname of the Cloudflare LB. Applications do not use a proxy's address.":
    "Exemple : db.example.com. C’est le nom d’hôte du LB Cloudflare. Les applications n’utilisent pas l’adresse d’un proxy.",
  "Enter the hostname of the Cloudflare LB. A single address is enough, even with several proxies behind it.":
    "Saisissez le nom d’hôte du LB Cloudflare. Une seule adresse suffit, même avec plusieurs proxys derrière.",
  "Floating IP address (optional)": "Adresse IP flottante (optionnel)",
  "Example: 10.20.0.50. Leave empty if you are only documenting the mechanism.":
    "Exemple : 10.20.0.50. Laissez vide si vous documentez seulement le mécanisme.",
  "The same IP must be able to move from the first proxy to the second if the first goes down.":
    "La même IP doit pouvoir passer du premier proxy au second si le premier tombe.",
  " : you configure the load balancer and the list of proxies. Then, if a proxy goes down, the load balancer sends new connections to an available proxy. The application keeps the same address.":
    " : vous configurez le répartiteur et la liste des proxys. Ensuite, si un proxy tombe, le répartiteur envoie les nouvelles connexions vers un proxy disponible. L’application garde la même adresse.",
  " : you configure the Cloudflare load balancer and the list of proxies. Then, if a proxy goes down, the LB sends new connections to an available proxy. The application keeps the same address.":
    " : vous configurez le load balancer Cloudflare et la liste des proxys. Ensuite, si un proxy tombe, le LB envoie les nouvelles connexions vers un proxy disponible. L’application garde la même adresse.",
  " : your applications use an IP that can move from one proxy to another if your network allows it. The failover mechanism is configured outside Pontria.":
    " : vos applications utilisent une IP qui peut passer d’un proxy à l’autre si votre réseau le permet. Le mécanisme de bascule se configure hors de Pontria.",
  "Which type should you choose?": "Quel type choisir ?",
  "Pontria records the address. The load balancer, Cloudflare LB, or floating IP is configured on your side.":
    "Pontria enregistre l’adresse. Le répartiteur, le LB Cloudflare ou l’IP flottante se configure de votre côté.",
  "No proxy available for this access point.":
    "Aucun proxy disponible pour ce point d’accès.",
  "Copy the address of {name}": "Copier l’adresse de {name}",
  "HTTP probe · {port}/ready": "Sonde HTTP · {port}/ready",
  "Declare external access": "Déclarer un accès externe",
  "Pontria records the address your applications will use. The load balancer, Cloudflare LB, or floating IP is configured on your side.":
    "Pontria enregistre l’adresse que vos applications utiliseront. Le répartiteur, le LB Cloudflare ou l’IP flottante se configure de votre côté.",
  "Proxy access point": "Point d’accès proxy",
  "The exposure forwards connections to the proxies of this access point. For read and write, choose the one in Write mode, for example pg-prod-rw.":
    "L’exposition transmet les connexions aux proxys de ce point d’accès. Pour lire et écrire, choisissez celui en Écriture, par exemple pg-prod-rw.",
  "Exposure type": "Type d’exposition",
  "Address and encryption": "Adresse et chiffrement",
  "Exposed port": "Port exposé",
  "Port that applications connect to. The load balancer can listen here and forward to the proxies on {proxyPort}.":
    "Port auquel les applications se connectent. Le répartiteur peut écouter ici et transmettre aux proxys sur {proxyPort}.",
  "Port that applications connect to on this address.":
    "Port auquel les applications se connectent sur cette adresse.",
  "The proxies of this access point listen on port {proxyPort}.":
    "Les proxys de ce point d’accès écoutent sur le port {proxyPort}.",
  "In passthrough mode, the load balancer forwards the TLS connection and the proxy presents its certificate. In termination mode, the load balancer presents its own certificate to clients.":
    "En passthrough, le répartiteur transmet la connexion TLS et le proxy présente son certificat. En terminaison, le répartiteur présente son propre certificat aux clients.",
  "The certificate presented to applications is the proxy's.":
    "Le certificat présenté aux applications est celui du proxy.",
  "The certificate presented to applications is the load balancer's.":
    "Le certificat présenté aux applications est celui du répartiteur.",
  "Passthrough (recommended)": "Passthrough (recommandé)",
  "TLS termination": "Terminaison TLS",
  "Floating IP notes": "Notes sur l’IP flottante",
  "Private network or hosting provider service":
    "Réseau privé ou service de l’hébergeur",
  "Explain how the address can move between servers, for example via ARP or the hosting provider's API.":
    "Précisez comment l’adresse peut changer de serveur, par exemple via ARP ou l’API de l’hébergeur.",
  "An approved client must verify the connection before the exposure is considered verified.":
    "Un client approuvé doit vérifier la connexion avant que l’exposition soit considérée comme vérifiée.",
  "Load balancer health check": "Contrôle de santé du répartiteur",
  "These values are instructions to replicate on your load balancer. Pontria does not configure this check for you.":
    "Ces valeurs sont des consignes à reporter sur votre répartiteur. Pontria ne configure pas ce contrôle à votre place.",
  "Proxy health path": "Chemin santé des proxies",
  "Example: http://{host}:{port}/ready. A 200 response indicates that this proxy can accept connections.":
    "Exemple : http://{host}:{port}/ready. Une réponse 200 indique que ce proxy peut recevoir des connexions.",
  "HTTP route queried on each proxy's health port.":
    "Route HTTP interrogée sur le port de santé de chaque proxy.",
  "The load balancer queries this route on each proxy listed below.":
    "Le répartiteur interroge cette route sur chaque proxy listé ci-dessous.",
  "Health interval (s)": "Intervalle santé (s)",
  "10 means a check every 10 seconds. Removing a failing proxy also depends on the number of failures required by your load balancer.":
    "10 signifie une vérification toutes les 10 secondes. Le retrait d’un proxy défaillant dépend aussi du nombre d’échecs exigé par votre répartiteur.",
  "Path and proxies to configure": "Trajet et proxys à configurer",
  " → an available proxy": " → un proxy disponible",
  " → the proxy hosting the floating IP":
    " → le proxy qui porte l’IP flottante",
  "Create exposure": "Créer l’exposition",
  "exposure-{id}": "exposition-{id}",
  "External access": "Accès externe",
  "address not provided": "adresse non renseignée",
  "Access point": "Point d’accès",
  "Last verification": "Dernière vérification",
  "Copy the address used by applications":
    "Copier l’adresse utilisée par les applications",
  "Not provided": "Non renseignée",
  "Load balancer state": "État du répartiteur",
  "Forwarded to proxy": "Transmis au proxy",
  "Terminated at load balancer": "Terminé au répartiteur",
  "Destination proxies": "Proxys de destination",
  "Configure these addresses behind the load balancer, Cloudflare LB, or floating IP. These are the proxies, never the data servers.":
    "Configurez ces adresses derrière le répartiteur, le LB Cloudflare ou l’IP flottante. Ce sont les proxys, jamais les serveurs de données.",
  "A proxy marked Unavailable did not respond to the last check. Check the proxy, then the load balancer.":
    "Un proxy marqué Indisponible n’a pas répondu au dernier contrôle. Vérifiez le proxy, puis le répartiteur.",
  "No destination proxy available.": "Aucun proxy de destination disponible.",
  "Verification and guide": "Vérification et guide",
  "Pending operation: remove the old proxies from the load balancer, verify traffic to the new ones, confirm removal, then resume the operation.":
    "Opération en attente : retirez les anciens proxys dans le répartiteur, vérifiez le trafic vers les nouveaux, confirmez le retrait puis reprenez l’opération.",
  "Confirm backend removal": "Confirmer le retrait des backends",
  "Resume operation": "Reprendre l’opération",
  "Hide guide": "Masquer le guide",
  "Show guide": "Afficher le guide",
  "Verify connection": "Vérifier la connexion",
  "Retire exposure": "Retirer l’exposition",
  "Connection address": "Adresse de connexion",
  "Copy the guide address": "Copier l’adresse du guide",
  "What to do on your side": "À faire de votre côté",
  "Firewall and network": "Pare-feu et réseau",
  "Copy · {label}": "Copier · {label}",
  "Retirement archives the exposure in Pontria. The external configuration stays in service until it is removed at the provider.":
    "Le retrait archive l’exposition dans Pontria. La configuration externe reste en service jusqu’à son retrait chez le fournisseur.",
  "Confirm retirement": "Confirmer le retrait",
  "Exposures unavailable.": "Expositions indisponibles.",
  "Action failed.": "Action impossible.",
  "Guide unavailable.": "Guide indisponible.",
  Exposures: "Expositions",
  "Loading exposures": "Chargement des expositions",
  "Enable a proxy in": "Activez un proxy dans",
  "Access points": "Points d’accès",
  "to declare external access.": "pour déclarer un accès externe.",
  exposures: "les expositions",
  "No exposures": "Aucune exposition",
  "Declare access": "Déclarer un accès",
  "Declare the address your applications will use to reach an access point.":
    "Déclarez l’adresse que vos applications utiliseront pour joindre un point d’accès.",
};

export default messages;
