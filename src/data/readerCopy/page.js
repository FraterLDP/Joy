/* Runs inside the reader copy, in the reader's browser. It keeps comments there and sends nothing. */
(function () {
  "use strict";
  var book = JSON.parse(document.getElementById("book").textContent);
  var key = "joy-reader-" + book.copyId;
  var state = { reader: "", size: 19, comments: [] };
  var kept = true;
  /*
   * A browser can open a saved page and say, for that one visit, that nothing is kept for it.
   * So a visit that finds nothing keeps its comments under a name of their own, and never
   * writes over ones it could not see. The next visit puts them together.
   */
  var place = key + "-" + newId();
  var extra = [];
  try {
    var found = Object.keys(localStorage).filter(function (name) {
      return name === key || name.startsWith(key + "-");
    });
    found.sort().forEach(function (name) {
      var saved = JSON.parse(localStorage.getItem(name) || "null");
      if (!saved || !Array.isArray(saved.comments)) return;
      var known = state.comments.map(function (item) {
        return item.id;
      });
      state = {
        reader: saved.reader || state.reader,
        size: saved.size || state.size,
        comments: state.comments.concat(
          saved.comments.filter(function (item) {
            return !known.includes(item.id);
          }),
        ),
      };
      place = key;
      if (name !== key) extra.push(name);
    });
    // This tab kept something a moment ago, so look again before showing an empty page.
    var tab = history.state;
    if (place !== key && tab && tab.kept && tab.looks < 5) {
      history.replaceState({ kept: true, looks: tab.looks + 1 }, "");
      location.reload();
      return;
    }
  } catch {
    kept = false;
  }

  function make(tag, props, children) {
    var node = Object.assign(document.createElement(tag), props || {});
    (children || []).forEach(function (child) {
      node.append(child);
    });
    return node;
  }
  function save() {
    try {
      localStorage.setItem(place, JSON.stringify(state));
      if (place === key) {
        extra.splice(0).forEach(function (name) {
          localStorage.removeItem(name);
        });
      }
      kept = true;
      history.replaceState({ kept: true, looks: 0 }, "");
    } catch {
      kept = false;
    }
    count();
  }
  function count() {
    var total = state.comments.length;
    document.getElementById("count").textContent =
      total === 0
        ? "Tap a paragraph to comment."
        : total +
          (total === 1 ? " comment" : " comments") +
          (kept ? " kept here." : ". Not kept: send before you close.");
    document.getElementById("send").disabled = total === 0;
  }
  function newId() {
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, function (byte) {
      return byte.toString(16).padStart(2, "0");
    }).join("");
  }

  /** Says which words a comment is about: what is selected, or the start of the paragraph. */
  function quoteOf(paragraph) {
    var selection = window.getSelection();
    var picked = selection && !selection.isCollapsed ? selection.toString().trim() : "";
    var text = paragraph.dataset.text;
    if (picked && picked.length <= 400 && text.includes(picked)) return picked;
    if (text.length <= 110) return text;
    return text.slice(0, 110).replace(/\s+\S*$/, "");
  }

  function draw(comment) {
    var old = document.getElementById("c-" + comment.id);
    if (old) old.remove();
    var paragraph = document.getElementById(comment.place);
    if (!paragraph) return;
    paragraph.classList.add("has");
    var after = paragraph;
    while (after.nextElementSibling && after.nextElementSibling.classList.contains("note")) {
      after = after.nextElementSibling;
    }
    after.after(
      make("div", { className: "note ui", id: "c-" + comment.id }, [
        make("p", { textContent: comment.text }),
        make("button", {
          className: "plain",
          type: "button",
          textContent: "Change",
          onclick: function () {
            write(paragraph, comment);
          },
        }),
        make("button", {
          className: "plain",
          type: "button",
          textContent: "Remove",
          onclick: function () {
            state.comments = state.comments.filter(function (item) {
              return item.id !== comment.id;
            });
            document.getElementById("c-" + comment.id).remove();
            paragraph.classList.toggle(
              "has",
              state.comments.some(function (item) {
                return item.place === comment.place;
              }),
            );
            save();
          },
        }),
      ]),
    );
  }

  var open = null;
  function close() {
    if (open) open.remove();
    open = null;
  }
  function write(paragraph, comment) {
    // Words half typed are kept as a comment, never lost to a second tap.
    if (open) open.keep();
    close();
    var quote = comment ? comment.quote : quoteOf(paragraph);
    var area = make("textarea", { value: comment ? comment.text : "" });
    area.setAttribute("aria-label", "Your comment");
    var box = make("form", { className: "box ui" }, [
      make("p", {
        className: "quote",
        textContent: "“" + quote + (quote.length < paragraph.dataset.text.length ? "…" : "") + "”",
      }),
      area,
      make("div", { className: "row" }, [
        make("button", { className: "main", type: "submit", textContent: "Keep comment" }),
        make("button", { type: "button", textContent: "Cancel", onclick: close }),
      ]),
    ]);
    box.keep = function () {
      var text = area.value.trim();
      if (!text) return;
      if (comment) comment.text = text;
      else {
        comment = {
          id: newId(),
          place: paragraph.id,
          sceneId: paragraph.dataset.scene,
          chapter: paragraph.dataset.chapter,
          quote: quote,
          text: text,
          created: new Date().toISOString(),
        };
        state.comments.push(comment);
      }
      draw(comment);
      save();
    };
    box.onsubmit = function (event) {
      event.preventDefault();
      box.keep();
      close();
    };
    box.onkeydown = function (event) {
      if (event.key === "Escape") close();
    };
    paragraph.after(box);
    open = box;
    area.focus();
  }

  document.documentElement.classList.add("js");
  document.querySelectorAll(".p").forEach(function (paragraph) {
    paragraph.dataset.text = paragraph.textContent.replace(/\s+/g, " ").trim();
    var add = make("button", { className: "add", type: "button", textContent: "+" });
    add.setAttribute("aria-label", "Comment on: " + paragraph.dataset.text.slice(0, 60));
    paragraph.append(add);
    paragraph.addEventListener("click", function () {
      write(paragraph, null);
    });
  });
  state.comments.forEach(function (comment) {
    if (!comment.question) draw(comment);
  });

  document.querySelectorAll("textarea[data-question]").forEach(function (area) {
    var id = area.dataset.question;
    var mine = function (item) {
      return item.question === id;
    };
    var before = state.comments.find(mine);
    if (before) area.value = before.text;
    area.addEventListener("input", function () {
      var text = area.value.trim();
      var current = state.comments.find(mine);
      if (!text) {
        state.comments = state.comments.filter(function (item) {
          return !mine(item);
        });
      } else if (current) current.text = text;
      else {
        state.comments.push({
          id: newId(),
          question: id,
          asked: area.dataset.asked,
          sceneId: area.dataset.scene,
          chapter: area.dataset.chapter,
          quote: "",
          text: text,
          created: new Date().toISOString(),
        });
      }
      save();
    });
  });

  var name = document.getElementById("reader");
  name.value = state.reader;
  name.addEventListener("input", function () {
    state.reader = name.value.trim();
    save();
  });
  function showSize() {
    document.documentElement.style.setProperty("--size", state.size + "px");
  }
  function size(by) {
    state.size = Math.min(28, Math.max(15, state.size + by));
    showSize();
    save();
  }
  document.getElementById("smaller").onclick = function () {
    size(-2);
  };
  document.getElementById("larger").onclick = function () {
    size(2);
  };
  // Opening the page never saves: a browser slow to hand over the comments would lose them.
  showSize();

  document.getElementById("send").onclick = async function () {
    if (open) open.keep();
    close();
    if (!state.reader) {
      name.scrollIntoView({ block: "center" });
      name.focus();
      document.getElementById("count").textContent = "Write your name first.";
      return;
    }
    var clean = function (text) {
      return text.replace(/[^\p{L}\p{N} -]+/gu, "").trim();
    };
    var file = new File(
      [
        JSON.stringify({
          joy: "reader-comments",
          version: 1,
          bookId: book.bookId,
          copyId: book.copyId,
          title: book.title,
          reader: state.reader,
          comments: state.comments,
        }),
      ],
      clean(book.title) + " - comments from " + clean(state.reader) + ".txt",
      { type: "text/plain" },
    );
    // A phone can hand the file straight to mail or messages.
    if (
      matchMedia("(pointer: coarse)").matches &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({ files: [file], title: file.name });
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
      }
    }
    var link = make("a", { href: URL.createObjectURL(file), download: file.name });
    link.click();
    document.getElementById("count").textContent =
      "Saved “" +
      file.name +
      "” in your downloads. Send that file to " +
      (book.author || "the author") +
      ".";
  };
  addEventListener("beforeunload", function (event) {
    if (open) open.keep();
    if (!kept && state.comments.length) event.preventDefault();
  });
  document.querySelector(".bar").hidden = false;
  document.getElementById("who").hidden = false;
  count();
})();
