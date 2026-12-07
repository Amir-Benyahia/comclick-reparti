// La carte, utilisée par le serveur et par les écrans.
// ingredients : ce que le client peut retirer depuis son téléphone.
// cuissons : seulement pour les plats où on peut choisir la cuisson.
export const CATEGORIES = ['Entrées', 'Plats', 'Desserts']

export const MENU = [
  { id: 'burrata', category: 'Entrées', name: 'Burrata et tomates anciennes', price: 14,
    ingredients: ['Tomates anciennes', 'Basilic', 'Huile d\'olive', 'Pignons de pin'] },
  { id: 'veloute', category: 'Entrées', name: 'Velouté de potimarron', price: 11,
    ingredients: ['Crème fraîche', 'Noisettes torréfiées', 'Ciboulette'] },
  { id: 'tartare', category: 'Entrées', name: 'Tartare de saumon', price: 16,
    ingredients: ['Avocat', 'Citron vert', 'Sésame', 'Oignon rouge'] },

  { id: 'boeuf', category: 'Plats', name: 'Filet de bœuf, sauce au poivre', price: 34,
    cuissons: ['Bleu', 'Saignant', 'À point', 'Bien cuit'],
    ingredients: ['Sauce au poivre', 'Purée maison', 'Champignons'] },
  { id: 'bar', category: 'Plats', name: 'Bar rôti, beurre blanc', price: 28,
    cuissons: ['Nacré', 'À point'],
    ingredients: ['Beurre blanc', 'Fenouil confit', 'Câpres'] },
  { id: 'risotto', category: 'Plats', name: 'Risotto aux cèpes', price: 24,
    ingredients: ['Parmesan', 'Crème', 'Persil'] },

  { id: 'fondant', category: 'Desserts', name: 'Fondant au chocolat', price: 10,
    ingredients: ['Glace vanille', 'Noisettes', 'Chantilly'] },
  { id: 'tarte', category: 'Desserts', name: 'Tarte au citron meringuée', price: 9,
    ingredients: ['Meringue', 'Zestes de citron vert'] },
  { id: 'pavlova', category: 'Desserts', name: 'Pavlova aux fruits rouges', price: 11,
    ingredients: ['Chantilly', 'Coulis de framboise', 'Menthe'] },
]

export function findDish(id) {
  return MENU.find((d) => d.id === id)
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
    .sort((a, b) => b.similarity - a.similarity || a.price - b.price)
}
