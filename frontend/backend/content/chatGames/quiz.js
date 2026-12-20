"use strict";

/**
 * Bilgi yarışması question bank (chat games, draft A). Every question exists in all seven app
 * languages (tr, en, de, es, fr, pt, ru); the first option is the correct one and the engine
 * shuffles the order per game (lib/chatGames/engines/quiz.js). Short, timeless general
 * knowledge only: no brands, no politics, nothing about games or their publishers.
 */

const Q = [
  {
    id: "capital-japan",
    q: { tr: "Japonya'nın başkenti neresidir?", en: "What is the capital of Japan?", de: "Was ist die Hauptstadt von Japan?", es: "¿Cuál es la capital de Japón?", fr: "Quelle est la capitale du Japon ?", pt: "Qual é a capital do Japão?", ru: "Какая столица Японии?" },
    a: [
      { tr: "Tokyo", en: "Tokyo", de: "Tokio", es: "Tokio", fr: "Tokyo", pt: "Tóquio", ru: "Токио" },
      { tr: "Osaka", en: "Osaka", de: "Osaka", es: "Osaka", fr: "Osaka", pt: "Osaka", ru: "Осака" },
      { tr: "Kyoto", en: "Kyoto", de: "Kyoto", es: "Kioto", fr: "Kyoto", pt: "Quioto", ru: "Киото" },
      { tr: "Seul", en: "Seoul", de: "Seoul", es: "Seúl", fr: "Séoul", pt: "Seul", ru: "Сеул" },
    ],
  },
  {
    id: "planet-red",
    q: { tr: "Kızıl gezegen olarak bilinen gezegen hangisidir?", en: "Which planet is known as the red planet?", de: "Welcher Planet ist als der rote Planet bekannt?", es: "¿Qué planeta se conoce como el planeta rojo?", fr: "Quelle planète est appelée la planète rouge ?", pt: "Qual planeta é conhecido como o planeta vermelho?", ru: "Какую планету называют красной?" },
    a: [
      { tr: "Mars", en: "Mars", de: "Mars", es: "Marte", fr: "Mars", pt: "Marte", ru: "Марс" },
      { tr: "Venüs", en: "Venus", de: "Venus", es: "Venus", fr: "Vénus", pt: "Vênus", ru: "Венера" },
      { tr: "Jüpiter", en: "Jupiter", de: "Jupiter", es: "Júpiter", fr: "Jupiter", pt: "Júpiter", ru: "Юпитер" },
      { tr: "Merkür", en: "Mercury", de: "Merkur", es: "Mercurio", fr: "Mercure", pt: "Mercúrio", ru: "Меркурий" },
    ],
  },
  {
    id: "ocean-largest",
    q: { tr: "Dünyanın en büyük okyanusu hangisidir?", en: "Which is the largest ocean on Earth?", de: "Welcher ist der größte Ozean der Erde?", es: "¿Cuál es el océano más grande de la Tierra?", fr: "Quel est le plus grand océan de la Terre ?", pt: "Qual é o maior oceano da Terra?", ru: "Какой океан самый большой на Земле?" },
    a: [
      { tr: "Büyük Okyanus", en: "Pacific", de: "Pazifik", es: "Pacífico", fr: "Pacifique", pt: "Pacífico", ru: "Тихий" },
      { tr: "Atlas Okyanusu", en: "Atlantic", de: "Atlantik", es: "Atlántico", fr: "Atlantique", pt: "Atlântico", ru: "Атлантический" },
      { tr: "Hint Okyanusu", en: "Indian", de: "Indischer Ozean", es: "Índico", fr: "Indien", pt: "Índico", ru: "Индийский" },
      { tr: "Arktik Okyanusu", en: "Arctic", de: "Arktischer Ozean", es: "Ártico", fr: "Arctique", pt: "Ártico", ru: "Северный Ледовитый" },
    ],
  },
  {
    id: "water-boil",
    q: { tr: "Deniz seviyesinde su kaç derecede kaynar?", en: "At what temperature does water boil at sea level?", de: "Bei welcher Temperatur kocht Wasser auf Meereshöhe?", es: "¿A qué temperatura hierve el agua al nivel del mar?", fr: "À quelle température l'eau bout-elle au niveau de la mer ?", pt: "A que temperatura a água ferve ao nível do mar?", ru: "При какой температуре кипит вода на уровне моря?" },
    a: [
      { tr: "100 °C", en: "100 °C", de: "100 °C", es: "100 °C", fr: "100 °C", pt: "100 °C", ru: "100 °C" },
      { tr: "90 °C", en: "90 °C", de: "90 °C", es: "90 °C", fr: "90 °C", pt: "90 °C", ru: "90 °C" },
      { tr: "80 °C", en: "80 °C", de: "80 °C", es: "80 °C", fr: "80 °C", pt: "80 °C", ru: "80 °C" },
      { tr: "120 °C", en: "120 °C", de: "120 °C", es: "120 °C", fr: "120 °C", pt: "120 °C", ru: "120 °C" },
    ],
  },
  {
    id: "spider-legs",
    q: { tr: "Bir örümceğin kaç bacağı vardır?", en: "How many legs does a spider have?", de: "Wie viele Beine hat eine Spinne?", es: "¿Cuántas patas tiene una araña?", fr: "Combien de pattes a une araignée ?", pt: "Quantas pernas tem uma aranha?", ru: "Сколько ног у паука?" },
    a: [
      { tr: "8", en: "8", de: "8", es: "8", fr: "8", pt: "8", ru: "8" },
      { tr: "6", en: "6", de: "6", es: "6", fr: "6", pt: "6", ru: "6" },
      { tr: "10", en: "10", de: "10", es: "10", fr: "10", pt: "10", ru: "10" },
      { tr: "12", en: "12", de: "12", es: "12", fr: "12", pt: "12", ru: "12" },
    ],
  },
  {
    id: "continent-largest",
    q: { tr: "Yüzölçümü en büyük kıta hangisidir?", en: "Which continent has the largest area?", de: "Welcher Kontinent ist der flächengrößte?", es: "¿Qué continente tiene la mayor superficie?", fr: "Quel continent a la plus grande superficie ?", pt: "Qual continente tem a maior área?", ru: "Какой континент самый большой по площади?" },
    a: [
      { tr: "Asya", en: "Asia", de: "Asien", es: "Asia", fr: "Asie", pt: "Ásia", ru: "Евразия (Азия)" },
      { tr: "Afrika", en: "Africa", de: "Afrika", es: "África", fr: "Afrique", pt: "África", ru: "Африка" },
      { tr: "Avrupa", en: "Europe", de: "Europa", es: "Europa", fr: "Europe", pt: "Europa", ru: "Европа" },
      { tr: "Güney Amerika", en: "South America", de: "Südamerika", es: "América del Sur", fr: "Amérique du Sud", pt: "América do Sul", ru: "Южная Америка" },
    ],
  },
  {
    id: "gas-plants",
    q: { tr: "Bitkiler fotosentezde havadan hangi gazı alır?", en: "Which gas do plants take from the air for photosynthesis?", de: "Welches Gas nehmen Pflanzen für die Fotosynthese aus der Luft auf?", es: "¿Qué gas toman las plantas del aire para la fotosíntesis?", fr: "Quel gaz les plantes prennent-elles dans l'air pour la photosynthèse ?", pt: "Que gás as plantas retiram do ar na fotossíntese?", ru: "Какой газ растения берут из воздуха для фотосинтеза?" },
    a: [
      { tr: "Karbondioksit", en: "Carbon dioxide", de: "Kohlendioxid", es: "Dióxido de carbono", fr: "Dioxyde de carbone", pt: "Dióxido de carbono", ru: "Углекислый газ" },
      { tr: "Oksijen", en: "Oxygen", de: "Sauerstoff", es: "Oxígeno", fr: "Oxygène", pt: "Oxigênio", ru: "Кислород" },
      { tr: "Azot", en: "Nitrogen", de: "Stickstoff", es: "Nitrógeno", fr: "Azote", pt: "Nitrogênio", ru: "Азот" },
      { tr: "Helyum", en: "Helium", de: "Helium", es: "Helio", fr: "Hélium", pt: "Hélio", ru: "Гелий" },
    ],
  },
  {
    id: "minutes-day",
    q: { tr: "Bir günde kaç saat vardır?", en: "How many hours are there in a day?", de: "Wie viele Stunden hat ein Tag?", es: "¿Cuántas horas tiene un día?", fr: "Combien d'heures y a-t-il dans une journée ?", pt: "Quantas horas tem um dia?", ru: "Сколько часов в сутках?" },
    a: [
      { tr: "24", en: "24", de: "24", es: "24", fr: "24", pt: "24", ru: "24" },
      { tr: "12", en: "12", de: "12", es: "12", fr: "12", pt: "12", ru: "12" },
      { tr: "48", en: "48", de: "48", es: "48", fr: "48", pt: "48", ru: "48" },
      { tr: "36", en: "36", de: "36", es: "36", fr: "36", pt: "36", ru: "36" },
    ],
  },
  {
    id: "symbol-gold",
    q: { tr: "Altının kimyasal sembolü nedir?", en: "What is the chemical symbol for gold?", de: "Was ist das chemische Symbol für Gold?", es: "¿Cuál es el símbolo químico del oro?", fr: "Quel est le symbole chimique de l'or ?", pt: "Qual é o símbolo químico do ouro?", ru: "Какой химический символ у золота?" },
    a: [
      { tr: "Au", en: "Au", de: "Au", es: "Au", fr: "Au", pt: "Au", ru: "Au" },
      { tr: "Ag", en: "Ag", de: "Ag", es: "Ag", fr: "Ag", pt: "Ag", ru: "Ag" },
      { tr: "Go", en: "Go", de: "Go", es: "Go", fr: "Go", pt: "Go", ru: "Go" },
      { tr: "Gd", en: "Gd", de: "Gd", es: "Gd", fr: "Gd", pt: "Gd", ru: "Gd" },
    ],
  },
  {
    id: "mountain-highest",
    q: { tr: "Dünyanın en yüksek dağı hangisidir?", en: "What is the highest mountain in the world?", de: "Was ist der höchste Berg der Welt?", es: "¿Cuál es la montaña más alta del mundo?", fr: "Quelle est la plus haute montagne du monde ?", pt: "Qual é a montanha mais alta do mundo?", ru: "Какая гора самая высокая в мире?" },
    a: [
      { tr: "Everest", en: "Everest", de: "Mount Everest", es: "Everest", fr: "Everest", pt: "Everest", ru: "Эверест" },
      { tr: "K2", en: "K2", de: "K2", es: "K2", fr: "K2", pt: "K2", ru: "К2" },
      { tr: "Ağrı Dağı", en: "Mount Ararat", de: "Ararat", es: "Monte Ararat", fr: "Mont Ararat", pt: "Monte Ararat", ru: "Арарат" },
      { tr: "Kilimanjaro", en: "Kilimanjaro", de: "Kilimandscharo", es: "Kilimanjaro", fr: "Kilimandjaro", pt: "Kilimanjaro", ru: "Килиманджаро" },
    ],
  },
  {
    id: "triangle-angles",
    q: { tr: "Bir üçgenin iç açılarının toplamı kaç derecedir?", en: "What do the inner angles of a triangle add up to?", de: "Wie groß ist die Winkelsumme eines Dreiecks?", es: "¿Cuánto suman los ángulos interiores de un triángulo?", fr: "Quelle est la somme des angles d'un triangle ?", pt: "Quanto somam os ângulos internos de um triângulo?", ru: "Чему равна сумма углов треугольника?" },
    a: [
      { tr: "180°", en: "180°", de: "180°", es: "180°", fr: "180°", pt: "180°", ru: "180°" },
      { tr: "90°", en: "90°", de: "90°", es: "90°", fr: "90°", pt: "90°", ru: "90°" },
      { tr: "360°", en: "360°", de: "360°", es: "360°", fr: "360°", pt: "360°", ru: "360°" },
      { tr: "270°", en: "270°", de: "270°", es: "270°", fr: "270°", pt: "270°", ru: "270°" },
    ],
  },
  {
    id: "animal-largest",
    q: { tr: "Yaşayan en büyük hayvan hangisidir?", en: "Which is the largest living animal?", de: "Welches ist das größte lebende Tier?", es: "¿Cuál es el animal vivo más grande?", fr: "Quel est le plus grand animal vivant ?", pt: "Qual é o maior animal vivo?", ru: "Какое животное самое большое из ныне живущих?" },
    a: [
      { tr: "Mavi balina", en: "Blue whale", de: "Blauwal", es: "Ballena azul", fr: "Baleine bleue", pt: "Baleia-azul", ru: "Синий кит" },
      { tr: "Fil", en: "Elephant", de: "Elefant", es: "Elefante", fr: "Éléphant", pt: "Elefante", ru: "Слон" },
      { tr: "Zürafa", en: "Giraffe", de: "Giraffe", es: "Jirafa", fr: "Girafe", pt: "Girafa", ru: "Жираф" },
      { tr: "Köpekbalığı", en: "Shark", de: "Hai", es: "Tiburón", fr: "Requin", pt: "Tubarão", ru: "Акула" },
    ],
  },
  {
    id: "rainbow-colors",
    q: { tr: "Gökkuşağında kaç renk sayılır?", en: "How many colours are counted in a rainbow?", de: "Wie viele Farben zählt man im Regenbogen?", es: "¿Cuántos colores se cuentan en el arcoíris?", fr: "Combien de couleurs compte-t-on dans un arc-en-ciel ?", pt: "Quantas cores se contam no arco-íris?", ru: "Сколько цветов у радуги?" },
    a: [
      { tr: "7", en: "7", de: "7", es: "7", fr: "7", pt: "7", ru: "7" },
      { tr: "5", en: "5", de: "5", es: "5", fr: "5", pt: "5", ru: "5" },
      { tr: "6", en: "6", de: "6", es: "6", fr: "6", pt: "6", ru: "6" },
      { tr: "9", en: "9", de: "9", es: "9", fr: "9", pt: "9", ru: "9" },
    ],
  },
  {
    id: "capital-australia",
    q: { tr: "Avustralya'nın başkenti neresidir?", en: "What is the capital of Australia?", de: "Was ist die Hauptstadt von Australien?", es: "¿Cuál es la capital de Australia?", fr: "Quelle est la capitale de l'Australie ?", pt: "Qual é a capital da Austrália?", ru: "Какая столица Австралии?" },
    a: [
      { tr: "Kanberra", en: "Canberra", de: "Canberra", es: "Canberra", fr: "Canberra", pt: "Camberra", ru: "Канберра" },
      { tr: "Sidney", en: "Sydney", de: "Sydney", es: "Sídney", fr: "Sydney", pt: "Sydney", ru: "Сидней" },
      { tr: "Melbourne", en: "Melbourne", de: "Melbourne", es: "Melbourne", fr: "Melbourne", pt: "Melbourne", ru: "Мельбурн" },
      { tr: "Perth", en: "Perth", de: "Perth", es: "Perth", fr: "Perth", pt: "Perth", ru: "Перт" },
    ],
  },
  {
    id: "bones-adult",
    q: { tr: "Yetişkin bir insanda yaklaşık kaç kemik vardır?", en: "About how many bones does an adult human have?", de: "Wie viele Knochen hat ein erwachsener Mensch etwa?", es: "¿Cuántos huesos tiene aproximadamente un adulto?", fr: "Combien d'os a environ un adulte ?", pt: "Quantos ossos tem aproximadamente um adulto?", ru: "Сколько примерно костей у взрослого человека?" },
    a: [
      { tr: "206", en: "206", de: "206", es: "206", fr: "206", pt: "206", ru: "206" },
      { tr: "150", en: "150", de: "150", es: "150", fr: "150", pt: "150", ru: "150" },
      { tr: "312", en: "312", de: "312", es: "312", fr: "312", pt: "312", ru: "312" },
      { tr: "98", en: "98", de: "98", es: "98", fr: "98", pt: "98", ru: "98" },
    ],
  },
  {
    id: "moon-landing",
    q: { tr: "İnsanlar Ay'a ilk kez hangi yıl ayak bastı?", en: "In which year did people first walk on the Moon?", de: "In welchem Jahr betraten Menschen zum ersten Mal den Mond?", es: "¿En qué año pisaron las personas la Luna por primera vez?", fr: "En quelle année l'homme a-t-il marché sur la Lune pour la première fois ?", pt: "Em que ano as pessoas pisaram na Lua pela primeira vez?", ru: "В каком году люди впервые ступили на Луну?" },
    a: [
      { tr: "1969", en: "1969", de: "1969", es: "1969", fr: "1969", pt: "1969", ru: "1969" },
      { tr: "1959", en: "1959", de: "1959", es: "1959", fr: "1959", pt: "1959", ru: "1959" },
      { tr: "1975", en: "1975", de: "1975", es: "1975", fr: "1975", pt: "1975", ru: "1975" },
      { tr: "1981", en: "1981", de: "1981", es: "1981", fr: "1981", pt: "1981", ru: "1981" },
    ],
  },
  {
    id: "river-longest-africa",
    q: { tr: "Afrika'nın en uzun nehri hangisidir?", en: "What is the longest river in Africa?", de: "Was ist der längste Fluss Afrikas?", es: "¿Cuál es el río más largo de África?", fr: "Quel est le plus long fleuve d'Afrique ?", pt: "Qual é o rio mais longo da África?", ru: "Какая река самая длинная в Африке?" },
    a: [
      { tr: "Nil", en: "Nile", de: "Nil", es: "Nilo", fr: "Nil", pt: "Nilo", ru: "Нил" },
      { tr: "Kongo", en: "Congo", de: "Kongo", es: "Congo", fr: "Congo", pt: "Congo", ru: "Конго" },
      { tr: "Nijer", en: "Niger", de: "Niger", es: "Níger", fr: "Niger", pt: "Níger", ru: "Нигер" },
      { tr: "Zambezi", en: "Zambezi", de: "Sambesi", es: "Zambeze", fr: "Zambèze", pt: "Zambeze", ru: "Замбези" },
    ],
  },
  {
    id: "freeze-water",
    q: { tr: "Su kaç derecede donar?", en: "At what temperature does water freeze?", de: "Bei welcher Temperatur gefriert Wasser?", es: "¿A qué temperatura se congela el agua?", fr: "À quelle température l'eau gèle-t-elle ?", pt: "A que temperatura a água congela?", ru: "При какой температуре замерзает вода?" },
    a: [
      { tr: "0 °C", en: "0 °C", de: "0 °C", es: "0 °C", fr: "0 °C", pt: "0 °C", ru: "0 °C" },
      { tr: "10 °C", en: "10 °C", de: "10 °C", es: "10 °C", fr: "10 °C", pt: "10 °C", ru: "10 °C" },
      { tr: "-10 °C", en: "-10 °C", de: "-10 °C", es: "-10 °C", fr: "-10 °C", pt: "-10 °C", ru: "-10 °C" },
      { tr: "4 °C", en: "4 °C", de: "4 °C", es: "4 °C", fr: "4 °C", pt: "4 °C", ru: "4 °C" },
    ],
  },
  {
    id: "hexagon-sides",
    q: { tr: "Altıgenin kaç kenarı vardır?", en: "How many sides does a hexagon have?", de: "Wie viele Seiten hat ein Sechseck?", es: "¿Cuántos lados tiene un hexágono?", fr: "Combien de côtés a un hexagone ?", pt: "Quantos lados tem um hexágono?", ru: "Сколько сторон у шестиугольника?" },
    a: [
      { tr: "6", en: "6", de: "6", es: "6", fr: "6", pt: "6", ru: "6" },
      { tr: "5", en: "5", de: "5", es: "5", fr: "5", pt: "5", ru: "5" },
      { tr: "8", en: "8", de: "8", es: "8", fr: "8", pt: "8", ru: "8" },
      { tr: "7", en: "7", de: "7", es: "7", fr: "7", pt: "7", ru: "7" },
    ],
  },
  {
    id: "closest-star",
    q: { tr: "Dünya'ya en yakın yıldız hangisidir?", en: "Which star is closest to Earth?", de: "Welcher Stern ist der Erde am nächsten?", es: "¿Qué estrella está más cerca de la Tierra?", fr: "Quelle étoile est la plus proche de la Terre ?", pt: "Qual estrela está mais próxima da Terra?", ru: "Какая звезда ближе всего к Земле?" },
    a: [
      { tr: "Güneş", en: "The Sun", de: "Die Sonne", es: "El Sol", fr: "Le Soleil", pt: "O Sol", ru: "Солнце" },
      { tr: "Sirius", en: "Sirius", de: "Sirius", es: "Sirio", fr: "Sirius", pt: "Sírius", ru: "Сириус" },
      { tr: "Kutup Yıldızı", en: "Polaris", de: "Polarstern", es: "Estrella Polar", fr: "Étoile polaire", pt: "Estrela Polar", ru: "Полярная звезда" },
      { tr: "Vega", en: "Vega", de: "Wega", es: "Vega", fr: "Véga", pt: "Vega", ru: "Вега" },
    ],
  },
  {
    id: "capital-canada",
    q: { tr: "Kanada'nın başkenti neresidir?", en: "What is the capital of Canada?", de: "Was ist die Hauptstadt von Kanada?", es: "¿Cuál es la capital de Canadá?", fr: "Quelle est la capitale du Canada ?", pt: "Qual é a capital do Canadá?", ru: "Какая столица Канады?" },
    a: [
      { tr: "Ottava", en: "Ottawa", de: "Ottawa", es: "Ottawa", fr: "Ottawa", pt: "Ottawa", ru: "Оттава" },
      { tr: "Toronto", en: "Toronto", de: "Toronto", es: "Toronto", fr: "Toronto", pt: "Toronto", ru: "Торонто" },
      { tr: "Vancouver", en: "Vancouver", de: "Vancouver", es: "Vancouver", fr: "Vancouver", pt: "Vancouver", ru: "Ванкувер" },
      { tr: "Montreal", en: "Montreal", de: "Montreal", es: "Montreal", fr: "Montréal", pt: "Montreal", ru: "Монреаль" },
    ],
  },
  {
    id: "heart-chambers",
    q: { tr: "İnsan kalbinin kaç odacığı vardır?", en: "How many chambers does the human heart have?", de: "Wie viele Kammern hat das menschliche Herz (Vorhöfe und Kammern zusammen)?", es: "¿Cuántas cavidades tiene el corazón humano?", fr: "Combien de cavités compte le cœur humain ?", pt: "Quantas cavidades tem o coração humano?", ru: "Сколько камер в сердце человека?" },
    a: [
      { tr: "4", en: "4", de: "4", es: "4", fr: "4", pt: "4", ru: "4" },
      { tr: "2", en: "2", de: "2", es: "2", fr: "2", pt: "2", ru: "2" },
      { tr: "3", en: "3", de: "3", es: "3", fr: "3", pt: "3", ru: "3" },
      { tr: "6", en: "6", de: "6", es: "6", fr: "6", pt: "6", ru: "6" },
    ],
  },
  {
    id: "desert-largest-hot",
    q: { tr: "Dünyanın en büyük sıcak çölü hangisidir?", en: "What is the largest hot desert in the world?", de: "Was ist die größte heiße Wüste der Welt?", es: "¿Cuál es el desierto cálido más grande del mundo?", fr: "Quel est le plus grand désert chaud du monde ?", pt: "Qual é o maior deserto quente do mundo?", ru: "Какая жаркая пустыня самая большая в мире?" },
    a: [
      { tr: "Sahra", en: "Sahara", de: "Sahara", es: "Sahara", fr: "Sahara", pt: "Saara", ru: "Сахара" },
      { tr: "Gobi", en: "Gobi", de: "Gobi", es: "Gobi", fr: "Gobi", pt: "Gobi", ru: "Гоби" },
      { tr: "Kalahari", en: "Kalahari", de: "Kalahari", es: "Kalahari", fr: "Kalahari", pt: "Kalahari", ru: "Калахари" },
      { tr: "Atacama", en: "Atacama", de: "Atacama", es: "Atacama", fr: "Atacama", pt: "Atacama", ru: "Атакама" },
    ],
  },
  {
    id: "square-root-81",
    q: { tr: "81'in karekökü kaçtır?", en: "What is the square root of 81?", de: "Was ist die Quadratwurzel aus 81?", es: "¿Cuál es la raíz cuadrada de 81?", fr: "Quelle est la racine carrée de 81 ?", pt: "Qual é a raiz quadrada de 81?", ru: "Чему равен квадратный корень из 81?" },
    a: [
      { tr: "9", en: "9", de: "9", es: "9", fr: "9", pt: "9", ru: "9" },
      { tr: "8", en: "8", de: "8", es: "8", fr: "8", pt: "8", ru: "8" },
      { tr: "7", en: "7", de: "7", es: "7", fr: "7", pt: "7", ru: "7" },
      { tr: "11", en: "11", de: "11", es: "11", fr: "11", pt: "11", ru: "11" },
    ],
  },
  {
    id: "penguin-home",
    q: { tr: "Penguenlerin çoğu hangi yarım kürede yaşar?", en: "In which hemisphere do most penguins live?", de: "Auf welcher Erdhalbkugel leben die meisten Pinguine?", es: "¿En qué hemisferio viven la mayoría de los pingüinos?", fr: "Dans quel hémisphère vivent la plupart des manchots ?", pt: "Em que hemisfério vive a maioria dos pinguins?", ru: "В каком полушарии живёт большинство пингвинов?" },
    a: [
      { tr: "Güney", en: "Southern", de: "Südhalbkugel", es: "Sur", fr: "Sud", pt: "Sul", ru: "Южном" },
      { tr: "Kuzey", en: "Northern", de: "Nordhalbkugel", es: "Norte", fr: "Nord", pt: "Norte", ru: "Северном" },
      { tr: "Doğu", en: "Eastern", de: "Osthalbkugel", es: "Este", fr: "Est", pt: "Leste", ru: "Восточном" },
      { tr: "Batı", en: "Western", de: "Westhalbkugel", es: "Oeste", fr: "Ouest", pt: "Oeste", ru: "Западном" },
    ],
  },
  {
    id: "light-speed-fast",
    q: { tr: "Hangisi daha hızlı yayılır?", en: "Which travels faster?", de: "Was breitet sich schneller aus?", es: "¿Qué viaja más rápido?", fr: "Qu'est-ce qui se propage le plus vite ?", pt: "O que viaja mais rápido?", ru: "Что распространяется быстрее?" },
    a: [
      { tr: "Işık", en: "Light", de: "Licht", es: "La luz", fr: "La lumière", pt: "A luz", ru: "Свет" },
      { tr: "Ses", en: "Sound", de: "Schall", es: "El sonido", fr: "Le son", pt: "O som", ru: "Звук" },
      { tr: "Rüzgar", en: "Wind", de: "Wind", es: "El viento", fr: "Le vent", pt: "O vento", ru: "Ветер" },
      { tr: "Deprem dalgası", en: "An earthquake wave", de: "Eine Erdbebenwelle", es: "Una onda sísmica", fr: "Une onde sismique", pt: "Uma onda sísmica", ru: "Сейсмическая волна" },
    ],
  },
  {
    id: "year-days",
    q: { tr: "Artık yılda kaç gün vardır?", en: "How many days does a leap year have?", de: "Wie viele Tage hat ein Schaltjahr?", es: "¿Cuántos días tiene un año bisiesto?", fr: "Combien de jours compte une année bissextile ?", pt: "Quantos dias tem um ano bissexto?", ru: "Сколько дней в високосном году?" },
    a: [
      { tr: "366", en: "366", de: "366", es: "366", fr: "366", pt: "366", ru: "366" },
      { tr: "365", en: "365", de: "365", es: "365", fr: "365", pt: "365", ru: "365" },
      { tr: "364", en: "364", de: "364", es: "364", fr: "364", pt: "364", ru: "364" },
      { tr: "360", en: "360", de: "360", es: "360", fr: "360", pt: "360", ru: "360" },
    ],
  },
  {
    id: "metal-liquid",
    q: { tr: "Oda sıcaklığında sıvı olan metal hangisidir?", en: "Which metal is liquid at room temperature?", de: "Welches Metall ist bei Raumtemperatur flüssig?", es: "¿Qué metal es líquido a temperatura ambiente?", fr: "Quel métal est liquide à température ambiante ?", pt: "Qual metal é líquido à temperatura ambiente?", ru: "Какой металл жидкий при комнатной температуре?" },
    a: [
      { tr: "Cıva", en: "Mercury", de: "Quecksilber", es: "Mercurio", fr: "Mercure", pt: "Mercúrio", ru: "Ртуть" },
      { tr: "Demir", en: "Iron", de: "Eisen", es: "Hierro", fr: "Fer", pt: "Ferro", ru: "Железо" },
      { tr: "Bakır", en: "Copper", de: "Kupfer", es: "Cobre", fr: "Cuivre", pt: "Cobre", ru: "Медь" },
      { tr: "Alüminyum", en: "Aluminium", de: "Aluminium", es: "Aluminio", fr: "Aluminium", pt: "Alumínio", ru: "Алюминий" },
    ],
  },
  {
    id: "olympic-rings",
    q: { tr: "Olimpiyat bayrağında kaç halka vardır?", en: "How many rings are on the Olympic flag?", de: "Wie viele Ringe hat die olympische Flagge?", es: "¿Cuántos aros tiene la bandera olímpica?", fr: "Combien d'anneaux y a-t-il sur le drapeau olympique ?", pt: "Quantos anéis há na bandeira olímpica?", ru: "Сколько колец на олимпийском флаге?" },
    a: [
      { tr: "5", en: "5", de: "5", es: "5", fr: "5", pt: "5", ru: "5" },
      { tr: "4", en: "4", de: "4", es: "4", fr: "4", pt: "4", ru: "4" },
      { tr: "6", en: "6", de: "6", es: "6", fr: "6", pt: "6", ru: "6" },
      { tr: "7", en: "7", de: "7", es: "7", fr: "7", pt: "7", ru: "7" },
    ],
  },
  {
    id: "capital-brazil",
    q: { tr: "Brezilya'nın başkenti neresidir?", en: "What is the capital of Brazil?", de: "Was ist die Hauptstadt von Brasilien?", es: "¿Cuál es la capital de Brasil?", fr: "Quelle est la capitale du Brésil ?", pt: "Qual é a capital do Brasil?", ru: "Какая столица Бразилии?" },
    a: [
      { tr: "Brasília", en: "Brasília", de: "Brasília", es: "Brasilia", fr: "Brasilia", pt: "Brasília", ru: "Бразилиа" },
      { tr: "Rio de Janeiro", en: "Rio de Janeiro", de: "Rio de Janeiro", es: "Río de Janeiro", fr: "Rio de Janeiro", pt: "Rio de Janeiro", ru: "Рио-де-Жанейро" },
      { tr: "São Paulo", en: "São Paulo", de: "São Paulo", es: "São Paulo", fr: "São Paulo", pt: "São Paulo", ru: "Сан-Паулу" },
      { tr: "Salvador", en: "Salvador", de: "Salvador", es: "Salvador", fr: "Salvador", pt: "Salvador", ru: "Салвадор" },
    ],
  },
];

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt", "ru"]);

/** App locale ("pt-BR", "en-GB") -> bank language. */
function bankLang(lang) {
  const l = String(lang || "").toLowerCase().slice(0, 2);
  return LANGS.includes(l) ? l : "en";
}

module.exports = { QUESTIONS: Object.freeze(Q), LANGS, bankLang };
