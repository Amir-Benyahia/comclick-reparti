// Tous les messages échangés entre les appareils et le serveur.
// Le détail (qui envoie, qui reçoit, contenu) est dans le README.
export const MSG = {
  // appareil -> serveur
  JOIN: 'join', // un écran se présente : { role, tableId, deviceId }
  TABLE_OPEN: 'table:open', // la réception ouvre une table : { tableId }
  TABLE_CLOSE: 'table:close', // la réception libère une table : { tableId }

  SEAT_OPEN: 'seat:open', // un client touche sa zone pour commencer : { tableId, seat }
  ORDER_ADD: 'order:add', // la table ajoute un plat dans une zone : { tableId, seat, dishId }
  ORDER_REMOVE: 'order:remove', // la table retire un plat pas encore envoyé : { tableId, seat, itemId }
  SEAT_VALIDATE: 'seat:validate', // un client valide (ou dévalide) dans sa zone : { tableId, seat, validated }
  ORDER_SEND: 'order:send', // le bouton du centre envoie la commande en cuisine : { tableId }
  ORDER_SEND_SEAT: 'order:send-seat', // pendant le repas, un client envoie seul ce qu'il recommande depuis sa zone : { tableId, seat }

  CLIENT_JOIN: 'client:join', // le téléphone se lie à sa place (QR de la zone) : { tableId, seat, clientId }
  DIET_SET: 'diet:set', // le téléphone envoie régimes et allergies : { tableId, clientId, diets, allergies }
  PICK_TOGGLE: 'pick:toggle', // le téléphone met ou retire un plat de sa présélection : { tableId, clientId, dishId }
  ORDER_CHOOSE: 'order:choose', // la table met un plat présélectionné dans sa case (entrée, plat, dessert) : { tableId, seat, dishId }
  SHARE_PROPOSE: 'share:propose', // le téléphone propose un plat à partager, il arrive au centre de la table : { tableId, clientId, dishId }
  SHARE_JOIN: 'share:join', // un client glisse le plat partagé vers sa zone : { tableId, seat, itemId }
  SHARE_LEAVE: 'share:leave', // il ne le partage plus : { tableId, seat, itemId }
  EDIT_START: 'edit:start', // bouton Modifier sur le téléphone : { tableId, seat, itemId }
  EDIT_CANCEL: 'edit:cancel', // le client abandonne la modification : { tableId, seat }
  EDIT_REQUEST: 'edit:request', // le téléphone envoie la modification : { tableId, clientId, itemId, mods }
  EDIT_ANSWER: 'edit:answer', // le serveur (ou la cuisine) accepte ou refuse : { tableId, itemId, accepted }
  EDIT_FORWARD: 'edit:forward', // le serveur ne sait pas et transmet la demande à la cuisine : { tableId, itemId }
  EDIT_PROPOSE: 'edit:propose', // la cuisine propose une alternative : { tableId, itemId, proposal }
  EDIT_PROPOSAL_ANSWER: 'edit:proposal:answer', // le client accepte ou refuse : { tableId, clientId, itemId, accepted }

  // appli téléphone & réception, hors du restaurant / accueil
  ACCOUNT_SET: 'account:set', // le client crée ou met à jour son compte : { name, phone, email }
  RESA_AVAILABILITY: 'resa:availability', // créneaux libres : { date, guests }, réponse { services }
  RESA_CREATE: 'resa:create', // demande de réservation : { date, time, guests, name, phone, occasion, placement, diets, note }
  RESA_CANCEL: 'resa:cancel', // annuler : { id }
  RESA_ACCEPT: 'resa:accept', // la réception accepte la demande et attribue les tables : { id, tableIds }
  RESA_REFUSE: 'resa:refuse', // la réception refuse la demande : { id, reason }
  RESA_PROPOSE: 'resa:propose', // la réception propose une alternative : { id, date, time, placement, note }
  RESA_ALT_ANSWER: 'resa:alt-answer', // le client accepte ou refuse l'alternative : { id, accepted }
  RESA_ASSIGN: 'resa:assign', // la réception modifie/attribue les tables d'une réservation : { id, tableIds }
  RESA_SEAT: 'resa:seat', // à l'arrivée, la réception installe le groupe sur ses tables : { id }
  RESA_CONFIRM: 'resa:confirm', // le client confirme sa venue après le rappel : { id }
  RESA_INVITE_INFO: 'resa:invite-info', // un invité ouvre le lien partagé : { code }, réponse { info } ou { error }
  RESA_GUEST_ADD: 'resa:guest-add', // l'invité donne son nom et ses régimes : { code, name, diets, allergies }
  WAIT_JOIN: 'wait:join', // liste d'attente sur un créneau complet : { date, time, guests, name, phone }
  WAIT_ACCEPT: 'wait:accept', // une table s'est libérée, le client la prend : { id }
  WAIT_DECLINE: 'wait:decline', // ou il n'en veut plus : { id }
  TABLE_LINK: 'table:link', // la réception couple deux tables : { tableId, otherId }
  TABLE_UNLINK: 'table:unlink', // et les découple : { tableId }
  PAY: 'pay', // payer sur le téléphone : { tableId, clientId, scope: 'moi' ou 'table' }
  REVIEW_ADD: 'review:add', // avis après le repas : { tableId, clientId, stars, comment }

  TICKET_START: 'ticket:start', // la cuisine commence les plats envoyés d'une table : { tableId }
  TICKET_READY: 'ticket:ready', // la cuisine a fini un plat : { tableId, itemId }
  ASSIST_REQUEST: 'assist:request',
  ASSIST_RESOLVE: 'assist:resolve',
  WAITER_RESERVATIONS: 'waiter:reservations',
  WAITER_CONTACTS: 'waiter:contacts',
  WALK_IN: 'resa:walk-in',
  RESA_ARRIVAL: 'resa:arrival',
  RESA_CLAIM: 'resa:claim',
  RESA_UNCLAIM: 'resa:unclaim',
  TABLE_RELEASE: 'table:release',
  TABLE_ASSIGN_WAITER: 'table:assign-waiter',
  WAITER_ASSIGNMENTS: 'waiter:assignments',
  WAITER_PLAN_RESERVATIONS: 'waiter:plan-reservations',
  ADMIN_LOGIN: 'admin:login',
  ADMIN_INIT: 'admin:init',
  ADMIN_CLOSE: 'admin:close',
  COURSE_START: 'course:start',
  COURSE_HELP: 'course:help',
  COURSE_HELP_ANSWER: 'course:help:answer',
  COURSE_FINISHED: 'course:finished', // clients : fin de l'étape et demande de débarrassage
  COURSE_CLEARED: 'course:cleared', // serveur : confirme le débarrassage
  COURSE_SERVED: 'course:served',
  DISH_SERVED: 'dish:served', // le serveur a apporté le plat : { tableId, itemId }
  DRINK_ORDER: 'drink:order', // la table commande des boissons directement au serveur : { tableId, items }
  DRINK_SERVED: 'drink:served', // le serveur confirme avoir servi les boissons : { tableId, orderId }

  // serveur -> appareils
  TABLE_STATE: 'table:state', // état d'une table, envoyé à la table et aux téléphones (sans les régimes)
  ALL_STATE: 'all:state', // état de toutes les tables, envoyé au personnel
  RESA_LIST: 'resa:list', // réservations, liste d'attente et avis, envoyé à la réception
  DEVICE_STATE: 'device:state', // compte, réservations et liste d'attente, envoyé à l'appli d'un téléphone
  DISH_READY: 'dish:ready', // notification pour le serveur : { tableId, dishName }
}

// Délai laissé au serveur, puis à la cuisine, pour répondre à une demande de modification.
export const EDIT_DELAY_MS = 60 * 1000
