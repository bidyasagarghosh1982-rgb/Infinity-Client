import React from "react";

const news = [
  { title: "Infinity Launcher Update", body: "Discover the latest features and improvements.", date: "December 2026", emoji: "🚀" },
  { title: "New Minecraft Updates", body: "Explore what's new in the latest Minecraft release.", date: "December 2026", emoji: "🎮" },
  { title: "Infinity Client Update", body: "New improvements are coming to Infinity Client.", date: "December 2026", emoji: "✨" }
];

export function NewsView() {
  return (
    <div className="page">
      <h2>Latest News</h2>
      <div className="news-list" style={{ maxWidth: 640, background: "#151126", border: "1px solid #302440", borderRadius: 9, padding: "7px 10px" }}>
        {news.map((n) => (
          <article key={n.title} style={{ display: "flex", gap: 10, padding: "9px 0", borderBottom: "1px solid #302440" }}>
            <div className="news-thumb" style={{ width: 42, height: 42, background: "#30204e", borderRadius: 7, display: "grid", placeItems: "center", fontSize: 20, flexShrink: 0 }}>{n.emoji}</div>
            <div>
              <strong style={{ display: "block", fontSize: 13 }}>{n.title}</strong>
              <small style={{ display: "block", fontSize: 12, color: "#a49ab7", marginTop: 4 }}>{n.body}</small>
              <span style={{ display: "block", fontSize: 11, color: "#a49ab7", marginTop: 4 }}>{n.date}</span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export default NewsView;
