// Shared by the page and the server. The start page lists the games in this order.
// Each id needs rules in src/games/index.ts and screens in public/screens.js.
export const GAMES = [
  {
    id: "group-think",
    name: "Group Think",
    pitch: "Say what everyone else will say. Match the crowd to score.",
    players: "Best with 4 or more",
  },
  {
    id: "werewolf",
    name: "Werewolf",
    pitch: "Find the werewolves before they pick off the village.",
    players: "Needs at least 4 players",
  },
  {
    id: "sketchy-intel",
    name: "Sketchy Intel",
    pitch: "Draw it, guess it, pass it on. Then see how badly the message got mangled.",
    players: "Needs at least 4 players",
  },
  {
    id: "truth-be-sold",
    name: "Truth Be Sold",
    pitch: "Forge an answer to a strange but true fact, then spot the real one among the fakes.",
    players: "Needs at least 3 players",
  },
  {
    id: "word-gets-around",
    name: "Word Gets Around",
    pitch: "Two teams, one pile of phrases, three rounds: say anything, give one clue, then only draw.",
    players: "Needs at least 4 players",
  },
];
