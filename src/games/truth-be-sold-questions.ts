export interface Question {
  /** A true statement with its answer taken out and ____ left in its place. */
  prompt: string;
  answer: string;
  /** Other wordings that are also right or too close, so nobody can enter them as a fake. */
  also?: string[];
  /** Fakes to fill out the choices when there are few players. Keep three, and make sure they are wrong. */
  decoys: [string, string, string];
  /** Where the fact was checked. */
  source: string;
}

/**
 * Written for this game and safe for work. Add or remove entries freely, but keep at least 15.
 * Answers go without a leading "a" or "the", so word the prompt to fit any answer.
 */
export const QUESTIONS: Question[] = [
  // Animals
  { prompt: "Legend says the kingdom will fall if the ____ ever leave the Tower of London.", answer: "ravens", also: ["raven", "crows", "birds"], decoys: ["guards", "cats", "Crown Jewels"], source: "https://www.mentalfloss.com/article/76250/13-behind-scenes-secrets-ravenmaster-tower-london" },
  { prompt: "The word for a group of flamingos is a ____.", answer: "flamboyance", decoys: ["blush", "ballet", "wobble"], source: "https://animals.howstuffworks.com/birds/what-is-a-group-of-flamingos-called.htm" },
  { prompt: "The word for a group of porcupines is a ____.", answer: "prickle", decoys: ["bristle", "fortress", "pincushion"], source: "https://animals.howstuffworks.com/mammals/what-is-a-group-of-porcupines-called.htm" },
  { prompt: "A study in England found that cows are calmer when they are penned with their ____.", answer: "best friend", also: ["best friends", "friend", "friends", "favorite cow", "favorite cows"], decoys: ["favorite blanket", "farmer", "own reflection"], source: "https://vegnews.com/2011/7/cows-stress-when-separated" },
  { prompt: "Under ultraviolet light, the fur of a ____ glows blue-green.", answer: "platypus", decoys: ["chinchilla", "red panda", "guide dog"], source: "https://www.sciencenews.org/article/platypus-glow-blue-green-ultraviolet-light-fluorescent-fur" },
  { prompt: "Goats see the world through pupils shaped like ____.", answer: "rectangles", also: ["rectangle", "oblongs", "slots", "bars", "squares"], decoys: ["stars", "keyholes", "teardrops"], source: "https://www.smithsonianmag.com/science-nature/why-do-goats-have-rectangular-pupils-180956220/" },
  { prompt: "To win over a mate, a male gentoo penguin may present her with a carefully chosen ____.", answer: "pebble", also: ["stone", "rock"], decoys: ["feather", "squid", "snowball"], source: "https://en.wikipedia.org/wiki/Gentoo_penguin" },
  { prompt: "An octopus has blue blood and three ____.", answer: "hearts", also: ["heart"], decoys: ["stomachs", "tongues", "noses"], source: "https://www.smithsonianmag.com/science-nature/ten-wild-facts-about-octopuses-they-have-three-hearts-big-brains-and-blue-blood-7625828/" },
  { prompt: "In Switzerland, animal welfare law says you can't keep just one ____.", answer: "guinea pig", decoys: ["hamster", "tortoise", "python"], source: "https://www.mentalfloss.com/animals/pets/its-illegal-own-single-guinea-pig-switzerland" },
  { prompt: "At two historic libraries in Portugal, the books are protected from insects by a colony of ____.", answer: "bats", decoys: ["geckos", "swallows", "hedgehogs"], source: "https://www.smithsonianmag.com/travel/these-portuguese-libraries-are-infested-batsand-they-it-way-180969276/" },

  // Jobs and titles
  { prompt: "Norway's royal guard has a high-ranking honorary member who lives at Edinburgh Zoo and is a ____.", answer: "penguin", also: ["king penguin"], decoys: ["polar bear", "reindeer", "sea lion"], source: "https://en.wikipedia.org/wiki/Nils_Olav" },
  { prompt: "Larry, the cat at 10 Downing Street, holds the official title of ____ to the Cabinet Office.", answer: "Chief Mouser", also: ["mouser"], decoys: ["Lord Whisker", "Senior Napper", "Minister for Mice"], source: "https://en.wikipedia.org/wiki/Chief_Mouser_to_the_Cabinet_Office" },
  { prompt: "For 20 years, the honorary mayor of Talkeetna, Alaska, was a ____.", answer: "cat", decoys: ["moose", "snowman", "sled dog"], source: "https://en.wikipedia.org/wiki/Stubbs_(cat)" },
  { prompt: "Monowi, Nebraska, became known for having a single resident, who was its mayor, its librarian and its ____.", answer: "bartender", also: ["barkeeper", "barmaid", "tavern owner", "bar owner", "clerk", "treasurer", "secretary"], decoys: ["sheriff", "weather forecaster", "football coach"], source: "https://en.wikipedia.org/wiki/Monowi,_Nebraska" },
  { prompt: "Wimbledon keeps pigeons away from the tennis with the help of Rufus, who is a ____.", answer: "hawk", also: ["Harris hawk", "bird of prey", "bird"], decoys: ["border collie", "retired umpire", "robot owl"], source: "https://en.wikipedia.org/wiki/Rufus_the_Hawk" },
  { prompt: "Before alarm clocks were common, Mary Smith of London woke her clients by shooting ____ at their windows.", answer: "dried peas", also: ["peas"], decoys: ["corks", "acorns", "paper darts"], source: "https://en.wikipedia.org/wiki/Knocker-up" },
  { prompt: "One of the two people who invented the cotton candy machine worked as a ____.", answer: "dentist", also: ["confectioner", "candy maker"], decoys: ["beekeeper", "firefighter", "wig maker"], source: "https://en.wikipedia.org/wiki/Cotton_candy" },

  // History
  { prompt: "In 1932, the Australian army was sent out to deal with ____, and had little success.", answer: "emus", also: ["ostriches", "birds"], decoys: ["rabbits", "kangaroos", "camels"], source: "https://en.wikipedia.org/wiki/Emu_War" },
  { prompt: "Strictly speaking, Big Ben is not the name of the tower in London but of its ____.", answer: "bell", also: ["bells", "great bell"], decoys: ["architect", "spire", "night watchman"], source: "https://theweek.com/93779/big-ben-bell-not-actually-called-big-ben-and-four-more-fascinating-facts" },
  { prompt: "In 1919, a storage tank burst and flooded part of Boston with ____.", answer: "molasses", also: ["treacle", "syrup"], decoys: ["clam chowder", "lamp oil", "vinegar"], source: "https://en.wikipedia.org/wiki/Great_Molasses_Flood" },
  { prompt: "In 2007, about 170 Swiss soldiers got lost on a training march and accidentally invaded ____.", answer: "Liechtenstein", decoys: ["Austria", "Italy", "Luxembourg"], source: "https://www.cbsnews.com/news/swiss-accidentally-invade-liechtenstein" },
  { prompt: "In 1893, the US Supreme Court had to decide whether a ____ counts as a vegetable.", answer: "tomato", decoys: ["mushroom", "cucumber", "pumpkin"], source: "https://en.wikipedia.org/wiki/Nix_v._Hedden" },
  { prompt: "Calvin Coolidge had a White House pet called Rebecca, who was a ____.", answer: "raccoon", decoys: ["goose", "badger", "pygmy goat"], source: "https://en.wikipedia.org/wiki/Rebecca_(raccoon)" },
  { prompt: "To cheer up a sick brother, one of Theodore Roosevelt's sons took a ____ upstairs in the White House elevator.", answer: "pony", also: ["horse"], decoys: ["brass band", "bear cub", "snowman"], source: "https://www.nps.gov/thrb/learn/historyculture/the-roosevelt-pets.htm" },
  { prompt: "Abraham Lincoln is honored in the National ____ Hall of Fame.", answer: "Wrestling", decoys: ["Beard", "Bowling", "Chess"], source: "https://nwhof.org/hall_of_fame/awards/Outstanding_American" },
  { prompt: "On a trip around the world in 1922, the crime writer Agatha Christie learned to ____.", answer: "surf", also: ["surfing", "ride a wave", "surfboard"], decoys: ["pick locks", "juggle", "play the ukulele"], source: "https://www.mentalfloss.com/literature/authors/agatha-christie-surfing" },
  { prompt: "Beethoven is said to have made his coffee with exactly 60 ____.", answer: "beans", also: ["coffee beans"], decoys: ["stirs", "drops of milk", "grains of sugar"], source: "https://www.baristahustle.com/research-papers/beating-the-beat-on-beethovens-coffee-habits-part-2/" },

  // Inventions and brands
  { prompt: "The people who came up with Bubble Wrap were trying to make a new kind of ____.", answer: "wallpaper", also: ["wall covering"], decoys: ["shower curtain", "raincoat", "mattress"], source: "https://en.wikipedia.org/wiki/Bubble_wrap" },
  { prompt: "The man who designed the Pringles can asked for some of his ashes to be buried in a ____.", answer: "Pringles can", also: ["Pringles tube", "can", "chip can", "tube"], decoys: ["potato field", "cookie jar", "golf bag"], source: "https://content.time.com/time/business/article/0,8599,1811730,00.html" },
  { prompt: "The first thing ever sold by scanning its barcode at a supermarket checkout was a pack of ____.", answer: "chewing gum", also: ["gum", "Wrigley's", "Juicy Fruit"], decoys: ["batteries", "bacon", "playing cards"], source: "https://www.smithsonianmag.com/innovation/history-of-bar-code-180956704/" },
  { prompt: "The Bluetooth logo is made by joining together two ancient ____.", answer: "runes", also: ["letters", "symbols", "Viking letters"], decoys: ["axes", "constellations", "ship sails"], source: "https://en.wikipedia.org/wiki/Bluetooth" },
  { prompt: "Nintendo started out in 1889 as a maker of ____.", answer: "playing cards", also: ["cards", "hanafuda", "hanafuda cards"], decoys: ["paper umbrellas", "wooden puzzles", "tea sets"], source: "https://en.wikipedia.org/wiki/Nintendo" },
  { prompt: "Counting them one by one, LEGO has been called the world's biggest maker of ____.", answer: "tires", also: ["tyres", "wheels", "rubber tires"], decoys: ["doors", "flags", "tiny hats"], source: "https://en.wikipedia.org/wiki/Lego_tire" },
  { prompt: "The name Pez is short for the German word for ____.", answer: "peppermint", also: ["mint", "mints", "peppermints", "Pfefferminz"], decoys: ["brick", "pocket", "sweet tooth"], source: "https://en.wikipedia.org/wiki/Pez" },
  { prompt: "The Slinky was invented after a naval engineer watched a ____ fall off a shelf.", answer: "spring", also: ["coil", "tension spring"], decoys: ["coil of rope", "stack of plates", "sleepy cat"], source: "https://en.wikipedia.org/wiki/Slinky" },
  { prompt: "The idea for Velcro came from looking closely at ____ after a walk with a dog.", answer: "burrs", also: ["burdock", "seeds", "thistles", "burdock burrs", "plant burrs"], decoys: ["spider webs", "dog whiskers", "tree frogs"], source: "https://en.wikipedia.org/wiki/George_de_Mestral" },
  { prompt: "The first computer mouse, built in the 1960s, had a shell made of ____.", answer: "wood", also: ["wooden"], decoys: ["cork", "leather", "soap"], source: "https://en.wikipedia.org/wiki/Douglas_Engelbart" },
  { prompt: "The first webcam was set up at Cambridge University to keep an eye on a ____.", answer: "coffee pot", also: ["coffee machine", "coffee maker", "coffee", "kettle"], decoys: ["parking space", "goldfish", "snooker table"], source: "https://en.wikipedia.org/wiki/Trojan_Room_coffee_pot" },
  { prompt: "In 1947, a fault in a Harvard computer was traced to a trapped ____, which was then taped into the logbook.", answer: "moth", also: ["bug", "insect"], decoys: ["hairpin", "bee", "sandwich crust"], source: "https://www.si.edu/object/log-book-computer-bug:nmah_334663" },
  { prompt: "One of the first things ever sold on eBay was a broken ____.", answer: "laser pointer", also: ["laser"], decoys: ["accordion", "toaster", "garden gnome"], source: "https://en.wikipedia.org/wiki/EBay" },
  { prompt: "Amazon was first registered under the name ____, until a lawyer misheard it as \"cadaver\".", answer: "Cadabra", also: ["Abracadabra"], decoys: ["Calendar", "Cavendish", "Caviar"], source: "https://en.wikipedia.org/wiki/History_of_Amazon" },
  { prompt: "The first video uploaded to YouTube shows one of its founders at the ____.", answer: "zoo", also: ["San Diego Zoo"], decoys: ["dentist", "airport", "laundromat"], source: "https://en.wikipedia.org/wiki/Me_at_the_zoo" },
  { prompt: "The logo of Chupa Chups lollipops was designed by ____.", answer: "Salvador Dalí", also: ["Dali"], decoys: ["Pablo Picasso", "Walt Disney", "Joan Miró"], source: "https://en.wikipedia.org/wiki/Chupa_Chups" },
  { prompt: "The woman who invented Liquid Paper was the mother of a member of the ____.", answer: "Monkees", decoys: ["Beach Boys", "Eagles", "Apollo 11 crew"], source: "https://en.wikipedia.org/wiki/Bette_Nesmith_Graham" },
  { prompt: "WD-40 got the number in its name because it was the 40th ____.", answer: "attempt", also: ["try", "formula", "version", "recipe", "experiment"], decoys: ["customer", "day of the year", "patent"], source: "https://en.wikipedia.org/wiki/WD-40" },
  { prompt: "The name Jenga comes from a Swahili word that means to ____.", answer: "build", also: ["construct", "building"], decoys: ["wobble", "balance", "fall"], source: "https://en.wikipedia.org/wiki/Jenga" },
  { prompt: "Despite its name, Häagen-Dazs ice cream comes from ____.", answer: "New York", also: ["Bronx", "New York City", "NYC", "America", "USA", "United States"], decoys: ["Belgium", "Canada", "Wisconsin"], source: "https://en.wikipedia.org/wiki/Häagen-Dazs" },

  // Food
  { prompt: "In 1965, astronaut John Young got in trouble for sneaking a ____ into space.", answer: "corned beef sandwich", also: ["sandwich", "beef sandwich"], decoys: ["harmonica", "hamster", "bottle of ketchup"], source: "https://en.wikipedia.org/wiki/Gemini_3" },
  { prompt: "The Caesar salad was invented in ____.", answer: "Mexico", also: ["Tijuana"], decoys: ["Las Vegas", "Rome", "Switzerland"], source: "https://en.wikipedia.org/wiki/Caesar_salad" },
  { prompt: "The first Hawaiian pizza was made in ____.", answer: "Canada", also: ["Ontario", "Chatham"], decoys: ["Australia", "Germany", "Alaska"], source: "https://en.wikipedia.org/wiki/Hawaiian_pizza" },
  { prompt: "Fortune cookies can most likely be traced back to ____.", answer: "Japan", also: ["Kyoto"], decoys: ["Portugal", "Hong Kong", "Hollywood"], source: "https://en.wikipedia.org/wiki/Fortune_cookie" },
  { prompt: "Shipping large amounts of ____ takes care, because they can heat up and catch fire by themselves.", answer: "pistachios", also: ["nuts", "pistachio nuts"], decoys: ["bananas", "candles", "tennis balls"], source: "https://en.wikipedia.org/wiki/Pistachio" },
  { prompt: "Many families in Japan celebrate Christmas with a meal from ____.", answer: "KFC", also: ["Kentucky Fried Chicken", "fried chicken restaurant"], decoys: ["Pizza Hut", "7-Eleven", "IKEA"], source: "https://www.ksl.com/article/50544767/how-kfc-became-a-big-christmas-tradition-in-japan" },

  // Places, festivals and sport
  { prompt: "Scotland's national animal is the ____.", answer: "unicorn", decoys: ["Highland cow", "golden eagle", "Loch Ness Monster"], source: "https://nts.org.uk/stories/the-unicorn-scotlands-national-animal" },
  { prompt: "Researchers at the University of Glasgow counted 421 Scots words for ____.", answer: "snow", also: ["snowfall"], decoys: ["rain", "porridge", "being tired"], source: "https://www.gla.ac.uk/news/archiveofnews/2015/september/headline_424233_en.html" },
  { prompt: "In Iceland, road builders have held up projects to avoid upsetting ____.", answer: "elves", also: ["elf", "hidden people", "fairies"], decoys: ["puffins", "sleeping volcanoes", "sheep"], source: "https://www.nbcnews.com/news/world/icelands-hidden-elves-delay-road-projects-flna2d11792552" },
  { prompt: "The government of Bhutan is known for measuring its country's Gross National ____.", answer: "Happiness", also: ["Joy"], decoys: ["Laughter", "Kindness", "Altitude"], source: "https://en.wikipedia.org/wiki/Gross_National_Happiness" },
  { prompt: "Finland hosts a world championship in throwing ____.", answer: "mobile phones", also: ["phones", "cell phones", "mobiles"], decoys: ["frozen fish", "sauna buckets", "office chairs"], source: "https://en.wikipedia.org/wiki/Mobile_phone_throwing" },
  { prompt: "Every year, people tumble down a steep hill near Gloucester, England, chasing a ____.", answer: "cheese", also: ["wheel of cheese", "cheese wheel", "round of cheese"], decoys: ["barrel", "pancake", "greased pig"], source: "https://en.wikipedia.org/wiki/Cooper's_Hill_Cheese-Rolling_and_Wake" },
  { prompt: "At carnival time, the town of Ivrea, Italy, splits into teams for a battle fought with ____.", answer: "oranges", also: ["fruit", "citrus"], decoys: ["pillows", "fresh pasta", "water balloons"], source: "https://en.wikipedia.org/wiki/Battle_of_the_Oranges" },
  { prompt: "Each November, the city of Lopburi, Thailand, puts on a festival where the guests of honor are ____.", answer: "monkeys", also: ["macaques"], decoys: ["elephants", "grandmothers", "tuk-tuk drivers"], source: "https://en.wikipedia.org/wiki/Lopburi" },
  { prompt: "Each Christmas, the Swedish city of Gävle puts up a giant straw ____, which people keep setting on fire.", answer: "goat", decoys: ["star", "reindeer", "Viking ship"], source: "https://en.wikipedia.org/wiki/Gävle_goat" },
  { prompt: "At the 1928 Olympics, Germany's Alfred Hensel won a gold medal for ____.", answer: "town planning", also: ["city planning", "urban planning", "architecture", "designing a stadium", "stadium design"], decoys: ["kite flying", "poetry", "tug of war"], source: "https://en.wikipedia.org/wiki/Art_competitions_at_the_1928_Summer_Olympics" },
  { prompt: "In the first game of basketball, the players threw the ball into ____.", answer: "peach baskets", also: ["baskets", "fruit baskets", "peach basket"], decoys: ["laundry hampers", "milk pails", "barrels"], source: "https://www.history.com/this-day-in-history/basketball-invention-james-naismith" },

  // Words and space
  { prompt: "The metal band that holds the eraser on a pencil is called a ____.", answer: "ferrule", decoys: ["grommet", "collet", "nibbet"], source: "https://en.wikipedia.org/wiki/Ferrule" },
  { prompt: "Another name for the # symbol is the ____.", answer: "octothorpe", also: ["hash", "hashtag", "pound", "pound sign", "number sign", "hash sign", "sharp"], decoys: ["quadrille", "crosshatcher", "tetragraph"], source: "https://en.wikipedia.org/wiki/Number_sign" },
  { prompt: "Seen from Mars, the sky around the setting sun looks ____.", answer: "blue", decoys: ["green", "purple", "striped"], source: "https://svs.gsfc.nasa.gov/11875" },
  { prompt: "On Venus, a day lasts longer than a ____.", answer: "year", also: ["Venus year", "Venusian year"], decoys: ["century", "human lifetime", "presidential term"], source: "https://spaceplace.nasa.gov/all-about-venus/" },
];
