// Starts the Eastside Community Pantry page. Other modules import App to reach the page
// object, so the page and any assistant share one slot book.
import { PantryPage } from "./pantry-page.js";

export class App {
  static page = new PantryPage(document);
}

App.page.start();
