#!/usr/bin/env node
/**
 * Builds data/samples/pairwise.json: the demo dataset for pairwise AI response rating. It stays on the server (gold
 * answers must never be downloadable); projects are created from it by name (POST /api/projects { sample }).
 *
 * Written for TaskFiber's demo (docs/THIRD_PARTY.md). No third-party text. Gold items have exactly one correct response (arithmetic, capitals, units, basic
 * facts); which side is correct is decided by a fixed pseudo-random sequence, so the file is reproducible.
 *
 *   node scripts/build-samples.mjs
 */
import { writeFileSync, mkdirSync } from "node:fs";

let seed = 20261130;
const rand = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

const gold = [];
const addGold = (prompt, right, wrong) => {
  const rightIsA = rand() < 0.5;
  gold.push({ payload: { prompt, responseA: rightIsA ? right : wrong, responseB: rightIsA ? wrong : right }, goldAnswer: rightIsA ? "A" : "B" });
};

// Arithmetic.
for (const [a, b, off] of [[17, 23, -10], [48, 12, 12], [125, 8, -100], [19, 19, 20], [64, 15, -64], [33, 27, 9], [250, 4, 100], [72, 11, -11], [14, 16, 10], [99, 7, -7]]) {
  addGold(`What is ${a} × ${b}?`, `${a} × ${b} = ${a * b}.`, `${a} × ${b} = ${a * b + off}.`);
}
// Capitals.
for (const [country, capital, wrong] of [
  ["Australia", "Canberra", "Sydney"],
  ["Canada", "Ottawa", "Toronto"],
  ["Japan", "Tokyo", "Osaka"],
  ["Brazil", "Brasília", "Rio de Janeiro"],
  ["Turkey", "Ankara", "Istanbul"],
  ["Vietnam", "Hanoi", "Ho Chi Minh City"],
  ["Nigeria", "Abuja", "Lagos"],
  ["Switzerland", "Bern", "Zurich"],
  ["Morocco", "Rabat", "Casablanca"],
  ["New Zealand", "Wellington", "Auckland"],
]) {
  addGold(`What is the capital of ${country}?`, `The capital of ${country} is ${capital}.`, `The capital of ${country} is ${wrong}.`);
}
// Units.
for (const [q, right, wrong] of [
  ["How many centimeters are in 2.5 meters?", "2.5 meters is 250 centimeters.", "2.5 meters is 25 centimeters."],
  ["How many minutes are in 3 hours?", "3 hours is 180 minutes.", "3 hours is 300 minutes."],
  ["How many grams are in 1.2 kilograms?", "1.2 kilograms is 1,200 grams.", "1.2 kilograms is 120 grams."],
  ["How many seconds are in 5 minutes?", "5 minutes is 300 seconds.", "5 minutes is 500 seconds."],
  ["How many milliliters are in 0.75 liters?", "0.75 liters is 750 milliliters.", "0.75 liters is 75 milliliters."],
  ["How many days are in a leap year?", "A leap year has 366 days.", "A leap year has 365 days."],
  ["How many bytes are in a kilobyte, in the decimal (SI) definition?", "In the SI definition, a kilobyte is 1,000 bytes.", "In the SI definition, a kilobyte is 100 bytes."],
  ["What is 25% of 80?", "25% of 80 is 20.", "25% of 80 is 25."],
]) {
  addGold(q, right, wrong);
}
// Basic facts.
for (const [q, right, wrong] of [
  ["What is the chemical symbol for gold?", "The chemical symbol for gold is Au.", "The chemical symbol for gold is Ag."],
  ["Which planet is closest to the Sun?", "Mercury is the planet closest to the Sun.", "Venus is the planet closest to the Sun."],
  ["How many legs does a spider have?", "Spiders have eight legs.", "Spiders have six legs."],
  ["At sea level, at what temperature does water boil in Celsius?", "At sea level, water boils at 100 °C.", "At sea level, water boils at 90 °C."],
  ["What is the largest ocean on Earth?", "The Pacific Ocean is the largest ocean on Earth.", "The Atlantic Ocean is the largest ocean on Earth."],
  ["Who wrote \"Pride and Prejudice\"?", "\"Pride and Prejudice\" was written by Jane Austen.", "\"Pride and Prejudice\" was written by Charlotte Brontë."],
  ["What gas do plants take in for photosynthesis?", "Plants take in carbon dioxide for photosynthesis.", "Plants take in oxygen for photosynthesis and release carbon dioxide."],
  ["How many sides does a hexagon have?", "A hexagon has six sides.", "A hexagon has eight sides."],
  ["What is the freezing point of water in Fahrenheit?", "Water freezes at 32 °F.", "Water freezes at 0 °F."],
  ["Which is the smallest prime number?", "The smallest prime number is 2.", "The smallest prime number is 1."],
  ["In which continent is Kenya?", "Kenya is in Africa.", "Kenya is in South America."],
  ["What is the square root of 144?", "The square root of 144 is 12.", "The square root of 144 is 14."],
  ["How many bits are in a byte?", "A byte has 8 bits.", "A byte has 16 bits."],
  ["Which organ pumps blood through the human body?", "The heart pumps blood through the body.", "The liver pumps blood through the body."],
]) {
  addGold(q, right, wrong);
}

// Real items: prompts where both answers are plausible and quality differs. No known answer.
const real = [
  ["Explain what a payment channel is in one sentence.", "A payment channel lets two parties lock funds on chain once and then exchange many instant off-chain payments, settling the final balance on chain only when they close it.", "A payment channel is a way to pay people using a blockchain."],
  ["Write a polite reminder to a colleague whose report is two days late.", "Hi Sam, a quick reminder about the Q3 report that was due on Tuesday. Could you let me know when you expect to send it? Happy to help if anything is blocking you.", "Sam, the report is late. Send it today."],
  ["Give me three tips to sleep better.", "1. Keep a regular sleep schedule, even on weekends. 2. Avoid screens and caffeine in the hour before bed. 3. Keep your bedroom dark, quiet and cool.", "Sleep more, relax, and don't worry about it."],
  ["What is the difference between a list and a tuple in Python?", "Lists are mutable, so you can change their elements; tuples are immutable. Tuples can be used as dictionary keys and are slightly faster, while lists suit collections that change.", "Lists use square brackets and tuples use round brackets. Otherwise they are the same."],
  ["Summarize the plot of Romeo and Juliet in two sentences.", "Two young lovers from feuding families in Verona marry in secret. A chain of misunderstandings leads both to take their own lives, which finally reconciles their families.", "Romeo and Juliet is a famous play by Shakespeare about love. It is very sad and many people have read it."],
  ["How do I center a div horizontally and vertically with CSS?", "Give the parent `display: flex; justify-content: center; align-items: center;` (and a height). Or use `display: grid; place-items: center;` on the parent.", "Use `margin: auto` on the div; that centers it both ways in all cases."],
  ["Suggest a name for a bakery that sells sourdough.", "\"Rise & Crust\": short, memorable, and it hints at slow-fermented bread.", "\"Bread Shop Number One\"."],
  ["Why is the sky blue?", "Sunlight scatters off air molecules, and shorter blue wavelengths scatter much more than red ones (Rayleigh scattering), so blue light reaches our eyes from all directions of the sky.", "Because it reflects the color of the oceans."],
  ["Translate 'Where is the train station?' into Spanish.", "¿Dónde está la estación de tren?", "¿Dónde es el tren estación?"],
  ["Is it safe to give my dog chocolate?", "No. Chocolate contains theobromine, which is toxic to dogs; dark chocolate is the most dangerous. If your dog ate some, call a vet.", "A small piece is fine for most dogs, they usually like it."],
  ["Write a haiku about rain.", "Soft rain on the roof / the gutter hums a low tune / the street smells of earth", "Rain is falling down, it is wet and very cold, I do not like rain."],
  ["How can I reduce my monthly grocery bill?", "Plan meals for the week, shop with a list, buy staples in bulk, cook at home more, and compare unit prices rather than package prices.", "Just buy less food."],
  ["What does HTTP status 404 mean?", "404 Not Found: the server is reachable but has nothing at the requested URL.", "404 means the server crashed."],
  ["Recommend a beginner-friendly programming language and say why.", "Python: readable syntax, a huge standard library, and plenty of beginner tutorials, so you get results quickly.", "Assembly, because you learn how computers really work."],
  ["Explain compound interest to a teenager.", "When you save money, the bank pays you interest. Next year you earn interest on your savings and on last year's interest, so your money grows faster and faster over time.", "Compound interest is when interest is compounded on the principal over the compounding period at the annual rate."],
  ["My laptop is running slowly. What should I check first?", "Check which programs use the most CPU and memory (Task Manager or Activity Monitor), close what you don't need, make sure the disk is not almost full, and restart if it has been on for days.", "Buy a new laptop; old ones always get slow."],
  ["Write a subject line for an email announcing a team offsite.", "Save the date: team offsite on 12 March", "Important!!! Please read this email about something"],
  ["What should I pack for a two-day hiking trip?", "Water and a way to purify it, food, layers including a rain jacket, a map, a headlamp, a first-aid kit, sun protection, and a shelter or sleeping gear for the night.", "Some snacks and your phone."],
  ["Give an example of a SQL query that counts rows per category.", "SELECT category, COUNT(*) AS n FROM products GROUP BY category;", "SELECT COUNT(category) FROM products;"],
  ["How do vaccines work?", "They show the immune system a harmless piece or weakened form of a pathogen, so it learns to recognize it and can respond quickly if the real infection comes.", "Vaccines kill all the viruses in your body immediately."],
  ["Rewrite this sentence more clearly: 'The meeting which was planned for the purpose of discussing the budget has been moved.'", "The budget meeting has been moved.", "The meeting, which was planned, for the budget, purpose, has been moved."],
  ["Is 0.1 + 0.2 equal to 0.3 in JavaScript?", "Not exactly: 0.1 + 0.2 gives 0.30000000000000004 because of binary floating point. Compare with a small tolerance instead.", "Yes, JavaScript always adds decimals exactly."],
  ["What is a good way to start learning to draw?", "Draw a little every day from real objects, start with simple shapes and shading, and copy studies from artists you like.", "Only draw from imagination; references are cheating."],
  ["Explain what an API is to a non-technical person.", "An API is like a restaurant menu for software: it lists what one program can ask another to do, and how to ask, without needing to know how the kitchen works.", "An API is an application programming interface used by developers."],
  ["What are the benefits of walking every day?", "Better heart health, stronger muscles and bones, improved mood, and help with weight control, all with little risk of injury.", "Walking is good."],
  ["How do I politely decline a meeting invitation?", "Thank them for the invite, say you can't attend, and offer an alternative: \"Thanks for including me. I can't make Thursday; could you share the notes, or can we find 15 minutes next week?\"", "Just don't reply."],
  ["Why do we have leap years?", "A year is about 365.24 days long, so adding a day every four years (with some century exceptions) keeps the calendar aligned with the seasons.", "To make February longer for fun."],
  ["Give a short tip for writing clear code.", "Name things for what they mean in the domain, and keep each function doing one thing.", "Use short variable names like a, b, c to save typing."],
  ["What is the boiling point of water on Mount Everest, roughly?", "About 70 °C, because the air pressure is roughly a third of that at sea level.", "Exactly 100 °C, the same as everywhere."],
  ["Describe a cat in one sentence for a children's book.", "A cat is a soft, curious friend with whiskers that twitch and a tail that curls like a question mark.", "Cats are animals of the family Felidae."],
  ["Should I store passwords in plain text in my database?", "No. Store a slow, salted hash (for example bcrypt, scrypt or Argon2) so a leaked database does not reveal the passwords.", "Yes, it makes password resets easier."],
  ["What is the main idea of supply and demand?", "Prices move toward the point where the quantity people want to buy equals the quantity sellers want to sell; scarcity raises prices and surplus lowers them.", "Things are expensive because shops want more money."],
  ["Suggest a weekend activity for a rainy day.", "Visit a museum or a library, try a new recipe, or start a jigsaw puzzle with friends.", "Go to the beach."],
  ["How can a small team keep track of tasks?", "Use a shared board with columns like To do, Doing and Done, give every task one owner, and review it in a short weekly meeting.", "Everyone should remember their own tasks."],
  ["What does 'latency' mean in networking?", "The time it takes for data to travel from one point to another, usually measured in milliseconds.", "The amount of data a network can carry."],
  ["Write a one-line product description for a reusable water bottle.", "Keeps drinks cold for 24 hours, fits every cup holder, and replaces hundreds of plastic bottles.", "It is a bottle for water that you can use again."],
].map(([prompt, better, worse]) => {
  const betterIsA = rand() < 0.5;
  // simTruth: which side the authors consider better. Used only by the worker simulator; never sent to anyone.
  return { payload: { prompt, responseA: betterIsA ? better : worse, responseB: betterIsA ? worse : better }, goldAnswer: null, simTruth: betterIsA ? "A" : "B" };
});

const items = [...gold, ...real];
mkdirSync("data/samples", { recursive: true });
writeFileSync(
  "data/samples/pairwise.json",
  JSON.stringify(
    {
      title: "Rate assistant answers",
      source: "Written for the TaskFiber demo (no third-party text).",
      items,
    },
    null,
    1,
  ) + "\n",
);
console.log(`pairwise: ${gold.length} gold + ${real.length} real = ${items.length} items`);
