import {
  App,
  Editor,
  EditorPosition,
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  TFile,
} from "obsidian";
import type NaturalLanguageDates from "src/main";
import { generateMarkdownLink } from "src/utils";

interface IDateCompletion {
  label: string;
}

export default class DateSuggest extends EditorSuggest<IDateCompletion> {
  app: App;
  private plugin: NaturalLanguageDates;

  constructor(app: App, plugin: NaturalLanguageDates) {
    super(app);
    this.app = app;
    this.plugin = plugin;

    // @ts-ignore
    this.scope.register(["Shift"], "Enter", (evt: KeyboardEvent) => {
      // @ts-ignore
      this.suggestions.useSelectedItem(evt);
      return false;
    });

    this.updateInstructions();
  }

  open(): void {
    // The settings may have changed since the last time the menu was shown
    this.updateInstructions();
    super.open();
  }

  private updateInstructions(): void {
    const { autosuggestToggleLink, autosuggestKeepAlias } = this.plugin.settings;
    const purpose = autosuggestKeepAlias ? "Insert without alias" : "Keep text as alias";
    this.setInstructions(autosuggestToggleLink ? [{ command: "Shift", purpose }] : []);
  }

  private getAlias(label: string): string {
    // "Today" is capitalized for the menu, but reads as "today" mid-sentence.
    // Leave it alone if that's how it was typed.
    return this.plugin.settings.autosuggestKeepAlias && label !== this.context.query
      ? label.charAt(0).toLowerCase() + label.slice(1)
      : label;
  }

  private getFormattedWeek(label: string): string | null {
    const format = this.plugin.settings.autosuggestWeekFormat;
    const match = label.match(/^(last|this|next) week$/i);
    if (!format || !match) {
      return null;
    }

    // Count from today. parseDate() returns the first day of the week, and a Sunday
    // belongs to the previous ISO week.
    const offset = ["last", "this", "next"].indexOf(match[1].toLowerCase()) - 1;
    return window.moment().add(offset, "weeks").format(format);
  }

  getSuggestions(context: EditorSuggestContext): IDateCompletion[] {
    const suggestions = this.getDateSuggestions(context);
    if (suggestions.length) {
      return suggestions;
    }

    // catch-all if there are no matches
    return [{ label: context.query }];
  }

  getDateSuggestions(context: EditorSuggestContext): IDateCompletion[] {
    if (context.query.match(/^time/)) {
      return ["now", "+15 minutes", "+1 hour", "-15 minutes", "-1 hour"]
        .map((val) => ({ label: `time:${val}` }))
        .filter((item) => item.label.toLowerCase().startsWith(context.query));
    }
    if (context.query.match(/(next|last|this)/i)) {
      const reference = context.query.match(/(next|last|this)/i)[1];
      return [
        "week",
        "month",
        "year",
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ]
        .map((val) => ({ label: `${reference} ${val}` }))
        .filter((items) => items.label.toLowerCase().startsWith(context.query));
    }

    const relativeDate =
      context.query.match(/^in ([+-]?\d+)/i) || context.query.match(/^([+-]?\d+)/i);
    if (relativeDate) {
      const timeDelta = relativeDate[1];
      return [
        { label: `in ${timeDelta} minutes` },
        { label: `in ${timeDelta} hours` },
        { label: `in ${timeDelta} days` },
        { label: `in ${timeDelta} weeks` },
        { label: `in ${timeDelta} months` },
        { label: `${timeDelta} days ago` },
        { label: `${timeDelta} weeks ago` },
        { label: `${timeDelta} months ago` },
      ].filter((items) => items.label.toLowerCase().startsWith(context.query));
    }

    return [{ label: "Today" }, { label: "Yesterday" }, { label: "Tomorrow" }].filter(
      (items) => items.label.toLowerCase().startsWith(context.query)
    );
  }

  renderSuggestion(suggestion: IDateCompletion, el: HTMLElement): void {
    el.setText(suggestion.label);
  }

  selectSuggestion(suggestion: IDateCompletion, event: KeyboardEvent | MouseEvent): void {
    const { editor } = this.context;

    // Shift inverts the default
    let includeAlias = event.shiftKey !== this.plugin.settings.autosuggestKeepAlias;
    let dateStr = "";
    let makeIntoLink = this.plugin.settings.autosuggestToggleLink;
    const formattedWeek = this.getFormattedWeek(suggestion.label);

    if (suggestion.label.startsWith("time:")) {
      const timePart = suggestion.label.substring(5);
      dateStr = this.plugin.parseTime(timePart).formattedString;
      makeIntoLink = false;
    } else if (formattedWeek) {
      dateStr = formattedWeek;
    } else {
      const date = this.plugin.parseDate(suggestion.label);
      dateStr = date.formattedString;
      // Don't let a default alias hide an "Invalid date" link
      if (this.plugin.settings.autosuggestKeepAlias && !date.moment.isValid()) {
        includeAlias = false;
      }
    }

    if (makeIntoLink) {
      dateStr = generateMarkdownLink(
        this.app,
        dateStr,
        includeAlias ? this.getAlias(suggestion.label) : undefined
      );
    }

    editor.replaceRange(dateStr, this.context.start, this.context.end);
  }

  onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile
  ): EditorSuggestTriggerInfo {
    if (!this.plugin.settings.isAutosuggestEnabled) {
      return null;
    }

    const triggerPhrase = this.plugin.settings.autocompleteTriggerPhrase;
    const startPos = this.context?.start || {
      line: cursor.line,
      ch: cursor.ch - triggerPhrase.length,
    };

    if (!editor.getRange(startPos, cursor).startsWith(triggerPhrase)) {
      return null;
    }

    const precedingChar = editor.getRange(
      {
        line: startPos.line,
        ch: startPos.ch - 1,
      },
      startPos
    );

    // Short-circuit if `@` as a part of a word (e.g. part of an email address)
    if (precedingChar && /[`a-zA-Z0-9]/.test(precedingChar)) {
      return null;
    }

    return {
      start: startPos,
      end: cursor,
      query: editor.getRange(startPos, cursor).substring(triggerPhrase.length),
    };
  }
}
