// La carte, utilisée par le serveur et par les écrans.
// ingredients : ce que le client peut retirer depuis son téléphone.
// cuissons : seulement pour les plats où on peut choisir la cuisson.
// contient : ce qu'il y a dans le plat pour les régimes et allergies.
//   la valeur dit quel ingrédient l'apporte (on peut le retirer), null = dans la base du plat.
export const CATEGORIES = ['Entrées', 'Plats', 'Desserts']

export const MENU = [
  { id: 'burrata', category: 'Entrées', name: 'Burrata et tomates anciennes', price: 14,
    ingredients: ['Tomates anciennes', 'Basilic', 'Huile d\'olive', 'Pignons de pin'],
    contient: { lactose: null, 'fruits à coque': ['Pignons de pin'] } },
  { id: 'veloute', category: 'Entrées', name: 'Velouté de potimarron', price: 11,
    ingredients: ['Crème fraîche', 'Noisettes torréfiées', 'Ciboulette'],
    contient: { lactose: ['Crème fraîche'], 'fruits à coque': ['Noisettes torréfiées'] } },
  { id: 'tartare', category: 'Entrées', name: 'Tartare de saumon', price: 16,
    ingredients: ['Avocat', 'Citron vert', 'Sésame', 'Oignon rouge'],
    contient: { poisson: null, sésame: ['Sésame'] } },
  { id: 'carpaccio', category: 'Entrées', name: 'Carpaccio de bœuf', price: 17,
    ingredients: ['Parmesan', 'Roquette', "Huile d'olive", 'Pignons de pin'],
    contient: { viande: null, lactose: ['Parmesan'], 'fruits à coque': ['Pignons de pin'] } },
  { id: 'chevre', category: 'Entrées', name: 'Salade de chèvre chaud', price: 13,
    ingredients: ['Pain grillé', 'Miel', 'Noix', 'Salade'],
    contient: { lactose: null, gluten: ['Pain grillé'], 'fruits à coque': ['Noix'] } },

  { id: 'boeuf', category: 'Plats', name: 'Filet de bœuf, sauce au poivre', price: 34,
    cuissons: ['Bleu', 'Saignant', 'À point', 'Bien cuit'],
    ingredients: ['Sauce au poivre', 'Purée maison', 'Champignons'],
    contient: { viande: null, lactose: ['Purée maison'] } },
  { id: 'bar', category: 'Plats', name: 'Bar rôti, beurre blanc', price: 28,
    cuissons: ['Nacré', 'À point'],
    ingredients: ['Beurre blanc', 'Fenouil confit', 'Câpres'],
    contient: { poisson: null, lactose: ['Beurre blanc'] } },
  { id: 'risotto', category: 'Plats', name: 'Risotto aux cèpes', price: 24,
    ingredients: ['Parmesan', 'Crème', 'Persil'],
    contient: { lactose: ['Parmesan', 'Crème'] } },
  { id: 'poulet', category: 'Plats', name: 'Suprême de poulet rôti', price: 25,
    ingredients: ['Jus de volaille', 'Pommes grenailles', 'Haricots verts'],
    contient: { viande: null } },
  { id: 'pates', category: 'Plats', name: 'Pâtes fraîches à la truffe', price: 26,
    ingredients: ['Parmesan', 'Crème', 'Champignons'],
    contient: { gluten: null, œuf: null, lactose: ['Parmesan', 'Crème'] } },

  { id: 'fondant', category: 'Desserts', name: 'Fondant au chocolat', price: 10,
    ingredients: ['Glace vanille', 'Noisettes', 'Chantilly'],
    contient: { gluten: null, œuf: null, lactose: ['Glace vanille', 'Chantilly'], 'fruits à coque': ['Noisettes'] } },
  { id: 'tarte', category: 'Desserts', name: 'Tarte au citron meringuée', price: 9,
    ingredients: ['Meringue', 'Zestes de citron vert'],
    contient: { gluten: null, œuf: null, lactose: null } },
  { id: 'pavlova', category: 'Desserts', name: 'Pavlova aux fruits rouges', price: 11,
    ingredients: ['Chantilly', 'Coulis de framboise', 'Menthe'],
    contient: { œuf: null, lactose: ['Chantilly'] } },
  { id: 'tiramisu', category: 'Desserts', name: 'Tiramisu au café', price: 10,
    ingredients: ['Cacao', 'Mascarpone', 'Biscuits'],
    contient: { lactose: null, gluten: null, œuf: null } },
  { id: 'cremebrulee', category: 'Desserts', name: 'Crème brûlée à la vanille', price: 9,
    ingredients: ['Sucre caramélisé', 'Vanille'],
    contient: { lactose: null, œuf: null } },
]

export function findDish(id) {
  return MENU.find((d) => d.id === id)
}

// La photo d'un plat (photos libres de Wikimedia Commons, voir public/dish-photos/CREDITS.md).
export function dishPhoto(id) {
  return '/dish-photos/' + id + (['carpaccio', 'chevre', 'poulet', 'pates', 'tiramisu', 'cremebrulee'].includes(id) ? '_comclick.jpg' : '.jpg')
}

export const DRINK_CATEGORIES = ['Boissons froides', 'Boissons chaudes', 'Alcools']

export const DRINKS = [
  // Boissons froides
  { id: 'eau-plate', category: 'Boissons froides', name: 'Eau minérale plate 75 cl', price: 5, image: '/drink-art/eau-plate.jpg' },
  { id: 'eau-gazeuse', category: 'Boissons froides', name: 'Eau gazeuse 75 cl', price: 5, image: '/drink-art/eau-gazeuse.jpg' },
  { id: 'coca', category: 'Boissons froides', name: 'Coca-Cola 33 cl', price: 4, image: '/drink-art/coca.jpg' },
  { id: 'citronnade', category: 'Boissons froides', name: 'Citronnade maison', price: 6, image: '/drink-art/citronnade.jpg' },
  { id: 'jus-orange', category: 'Boissons froides', name: "Jus d'orange pressé", price: 6, image: '/drink-art/jus-orange.jpg' },
  { id: 'the-glace', category: 'Boissons froides', name: 'Thé glacé pêche', price: 5, image: '/drink-art/the-glace.jpg' },

  // Boissons chaudes
  { id: 'expresso', category: 'Boissons chaudes', name: 'Café expresso', price: 3, image: '/drink-art/expresso.jpg' },
  { id: 'allonge', category: 'Boissons chaudes', name: 'Café allongé', price: 3, image: '/drink-art/allonge.jpg' },
  { id: 'cappuccino', category: 'Boissons chaudes', name: 'Cappuccino', price: 4.5, image: '/drink-art/cappuccino.jpg' },
  { id: 'the-infusion', category: 'Boissons chaudes', name: 'Thé / Infusion', price: 4, image: '/drink-art/the-infusion.jpg' },

  // Alcools
  { id: 'vin-rouge', category: 'Alcools', name: 'Verre de vin rouge', price: 7, image: '/drink-art/vin-rouge.svg' },
  { id: 'vin-blanc', category: 'Alcools', name: 'Verre de vin blanc', price: 7, image: '/drink-art/vin-blanc.svg' },
  { id: 'biere', category: 'Alcools', name: 'Bière pression 25 cl', price: 5, image: '/drink-art/biere.svg' },
  { id: 'spritz', category: 'Alcools', name: 'Spritz', price: 9, image: '/drink-art/spritz.svg' },
]

export function findDrink(id) {
  return DRINKS.find((d) => d.id === id)
}

// Les régimes que le client peut cocher sur son téléphone.
export const DIETS = ['Halal', 'Casher', 'Végétarien', 'Vegan', 'Sans gluten', 'Sans lactose']

// Petit résumé d'une modification, par exemple "Saignant · sans Champignons".
export function modsSummary(mods) {
  if (!mods) return ''
  const parts = []
  if (mods.cuisson) parts.push(mods.cuisson)
  for (const r of mods.removed ?? []) parts.push('sans ' + r.toLowerCase())
  if (mods.note) parts.push('« ' + mods.note + ' »')
  return parts.join(' · ')
}

// Suggestions rapides à partir des plats de la carte, sans générer de nouveaux plats.
// On écarte les ingrédients explicitement exclus par une demande « sans X ».
// Les suggestions restent à confirmer par le chef, notamment en cas d'allergie.
function normalized(text) {
  return String(text ?? '').toLocaleLowerCase('fr-FR').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim()
}

export function suggestedAlternatives(dishId, note = '') {
  const original = findDish(dishId)
  if (!original) return []
  const terms = normalized(note)
  const excluded = [...terms.matchAll(/\bsans\s+([a-z]+(?:\s+[a-z]+){0,2})/g)]
    .map((match) => match[1].split(' ')[0])
    .filter((term) => term.length >= 3)
  const originalWords = new Set(normalized(original.name).split(' ').filter((w) => w.length >= 4))
  return MENU.filter((dish) => dish.category === original.category && dish.id !== original.id)
    .filter((dish) => !excluded.some((term) => {
      const description = normalized([dish.name, ...dish.ingredients].join(' '))
      // Ex. tomate / tomates, noisette / noisettes.
      return description.includes(term.slice(0, -1)) || description.includes(term)
    }))
    .map((dish) => ({
      ...dish,
      similarity: normalized(dish.name).split(' ').filter((w) => originalWords.has(w)).length,
    }))
    .sort((a, b) => b.similarity - a.similarity || a.price - b.price)}

// Ce que chaque régime ne peut pas manger.
const DIET_RULES = {
  Halal: ['viande', 'alcool'],
  Casher: ['viande', 'alcool'],
  Végétarien: ['viande', 'poisson'],
  Vegan: ['viande', 'poisson', 'lactose', 'œuf'],
  'Sans gluten': ['gluten'],
  'Sans lactose': ['lactose'],
}

// Les mots qu'un client peut taper dans ses allergies, rangés par catégorie.
const ALLERGY_WORDS = {
  lactose: ['lait', 'lactose', 'laitier', 'creme', 'beurre', 'fromage'],
  'fruits à coque': ['noix', 'noisette', 'amande', 'pignon', 'fruits a coque', 'fruit a coque', 'arachide', 'cacahuete'],
  gluten: ['gluten', 'ble', 'farine'],
  œuf: ['oeuf', 'œuf', 'oeufs'],
  poisson: ['poisson', 'saumon', 'bar'],
  sésame: ['sesame'],
  alcool: ['alcool', 'vin'],
}

const plain = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace('œ', 'oe')

// Les problèmes d'un plat pour ce client. Un ingrédient déjà retiré ne compte plus.
// Renvoie une liste de { tag, raison, aRetirer } : aRetirer est vide si on ne peut rien y faire.
export function dishWarnings(dish, diets = [], allergies = '', removed = []) {
  const words = plain(allergies).split(/[,;/]| et /).map((w) => w.trim()).filter((w) => w.length > 2)
  const warnings = []
  for (const [tag, from] of Object.entries(dish.contient ?? {})) {
    const left = from ? from.filter((ing) => !removed.includes(ing)) : null
    if (from && left.length === 0) continue
    const why = []
    for (const d of diets) if (DIET_RULES[d]?.includes(tag)) why.push(d)
    const known = ALLERGY_WORDS[tag] ?? [plain(tag)]
    const hit = words.some((w) => known.some((k) => w.includes(k) || k.includes(w))
      || (from ?? []).some((ing) => plain(ing).includes(w)))
    if (hit) why.push('allergie')
    if (why.length > 0) warnings.push({ tag, raison: why.join(', '), aRetirer: left ?? [] })
  }
  return warnings
}
