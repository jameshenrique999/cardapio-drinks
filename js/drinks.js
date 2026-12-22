// Conteúdo público do cardápio. O modo de preparo fica só no banco (tabela recipes).
// Os ids precisam ser iguais aos da tabela recipes em supabase/schema.sql.
export const DRINKS = [
  { id: "marula-milkshake", name: "Marula Milkshake", tagline: "Cremoso, doce, quase sobremesa.",
    ingredients: ["60 ml de licor de marula", "150 ml de leite", "2 bolas de sorvete de creme", "Calda de chocolate"] },
  { id: "marula-chocolate", name: "Marula com Chocolate Gelado", tagline: "Chocolate batido com gelo e marula.",
    ingredients: ["60 ml de licor de marula", "150 ml de achocolatado líquido", "Gelo a gosto"] },
  { id: "marula-tropical", name: "Marula Tropical", tagline: "Marula, coco e um toque de vodka.",
    ingredients: ["50 ml de licor de marula", "40 ml de leite de coco", "30 ml de vodka", "Gelo"] },
  { id: "pina-colada-vodka", name: "Piña Colada com Vodka", tagline: "Abacaxi e coco, na versão com vodka.",
    ingredients: ["50 ml de vodka", "100 ml de suco de abacaxi", "50 ml de leite de coco", "Gelo", "Leite condensado (opcional)"] },
  { id: "caipiroska-limao", name: "Caipiroska de Limão", tagline: "Limão macerado, bem gelada.",
    ingredients: ["50 ml de vodka", "1 limão", "2 colheres de chá de açúcar", "Gelo"] },
];
