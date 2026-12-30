///|
/// BranchRehearsal core library.
///
/// Checks an interactive short-drama branch graph for continuity breaks:
/// unreachable nodes, dead ends, and causal breaks where a path reaches a
/// gated node without the item that gate requires (for example opening a
/// tower door without ever picking up the key on that path).

///|
/// A story node. `gives` is an item granted on entering ("" for none),
/// `requires` is an item needed to enter ("" for none).
#derive(Debug)
pub struct Node {
  id : String
  title : String
  gives : String
  requires : String
  is_ending : Bool
}

///|
/// A directed branch edge from one node to another.
#derive(Debug)
pub struct Edge {
  from_id : String
  to_id : String
  label : String
}

///|
/// A whole branch graph with a designated start node.
#derive(Debug)
pub struct Graph {
  start_id : String
  nodes : Array[Node]
  edges : Array[Edge]
}

///|
/// Kinds of continuity problems the checker reports.
#derive(Debug, Eq)
pub enum IssueKind {
  Unreachable
  DeadEnd
  CausalBreak
  UnknownNode
}

///|
/// One reported problem, with a human readable explanation and fix hint.
#derive(Debug)
pub struct Issue {
  kind : IssueKind
  node_id : String
  detail : String
  fix : String
}

///|
/// Result of checking a graph. `health` is 0..100, 100 means clean.
#derive(Debug)
pub struct Report {
  issues : Array[Issue]
  health : Int32
  reachable_count : Int32
  node_count : Int32
}

///|
fn contains_str(xs : Array[String], x : String) -> Bool {
  for v in xs {
    if v == x {
      return true
    }
  }
  false
}

///|
fn find_node(g : Graph, id : String) -> Node? {
  for n in g.nodes {
    if n.id == id {
      return Some(n)
    }
  }
  None
}

///|
fn outgoing(g : Graph, id : String) -> Array[Edge] {
  let out : Array[Edge] = []
  for e in g.edges {
    if e.from_id == id {
      out.push(e)
    }
  }
  out
}

///|
/// Node ids reachable from the start, ignoring item gates.
pub fn reachable_ids(g : Graph) -> Array[String] {
  let seen : Array[String] = []
  let queue : Array[String] = [g.start_id]
  while !queue.is_empty() {
    let cur = queue[0]
    ignore(queue.remove(0))
    if contains_str(seen, cur) {
      continue
    }
    match find_node(g, cur) {
      None => ()
      Some(_) => {
        seen.push(cur)
        for e in outgoing(g, cur) {
          queue.push(e.to_id)
        }
      }
    }
  }
  seen
}

///|
/// Walk every simple path from the start carrying the items collected on
/// that path. Entering a node whose `requires` item is missing on the
/// current path is a causal break. Returns one issue per gated node.
fn causal_breaks(g : Graph) -> Array[Issue] {
  let issues : Array[Issue] = []
  let reported : Array[String] = []
  fn walk(id : String, items : Array[String], visited : Array[String]) -> Unit {
    match find_node(g, id) {
      None => ()
      Some(node) => {
        if node.requires != "" && !contains_str(items, node.requires) {
          if !contains_str(reported, node.id) {
            reported.push(node.id)
            issues.push({
              kind: CausalBreak,
              node_id: node.id,
              detail: "path reaches \"" +
              node.title +
              "\" without item \"" +
              node.requires +
              "\"",
              fix: "grant \"" +
              node.requires +
              "\" on every path to \"" +
              node.title +
              "\", or drop the gate",
            })
          }
          return
        }
        let next_items = items.copy()
        if node.gives != "" && !contains_str(next_items, node.gives) {
          next_items.push(node.gives)
        }
        let next_visited = visited.copy()
        next_visited.push(id)
        for e in outgoing(g, id) {
          if !contains_str(next_visited, e.to_id) {
            walk(e.to_id, next_items, next_visited)
          }
        }
      }
    }
  }
  walk(g.start_id, [], [])
  issues
}

///|
/// Health score: start at 100, deduct 20 per causal break, 10 per
/// unreachable node or dead end, 10 per unknown edge endpoint, floor 0.
pub fn health_of(issues : Array[Issue]) -> Int32 {
  let mut score = 100
  for issue in issues {
    score -= match issue.kind {
      CausalBreak => 20
      Unreachable => 10
      DeadEnd => 10
      UnknownNode => 10
    }
  }
  if score < 0 {
    0
  } else {
    score
  }
}

///|
/// Run all checks and build a report.
pub fn check(g : Graph) -> Report {
  let issues : Array[Issue] = []
  // Edge endpoints must exist.
  for e in g.edges {
    match find_node(g, e.from_id) {
      None =>
        issues.push({
          kind: UnknownNode,
          node_id: e.from_id,
          detail: "edge starts at unknown node \"" + e.from_id + "\"",
          fix: "add the node or fix the edge",
        })
      Some(_) => ()
    }
    match find_node(g, e.to_id) {
      None =>
        issues.push({
          kind: UnknownNode,
          node_id: e.to_id,
          detail: "edge leads to unknown node \"" + e.to_id + "\"",
          fix: "add the node or fix the edge",
        })
      Some(_) => ()
    }
  }
  // Reachability and dead ends.
  let reachable = reachable_ids(g)
  for n in g.nodes {
    if !contains_str(reachable, n.id) {
      issues.push({
        kind: Unreachable,
        node_id: n.id,
        detail: "node \"" + n.title + "\" is not reachable from the start",
        fix: "add a branch leading to \"" + n.title + "\" or remove it",
      })
    } else if !n.is_ending && outgoing(g, n.id).is_empty() {
      issues.push({
        kind: DeadEnd,
        node_id: n.id,
        detail: "node \"" +
        n.title +
        "\" has no outgoing branch and is not an ending",
        fix: "add an outgoing branch or mark \"" + n.title + "\" as an ending",
      })
    }
  }
  // Causal breaks along concrete paths.
  for issue in causal_breaks(g) {
    issues.push(issue)
  }
  {
    issues,
    health: health_of(issues),
    reachable_count: reachable.length(),
    node_count: g.nodes.length(),
  }
}

///|
pub fn kind_name(k : IssueKind) -> String {
  match k {
    Unreachable => "Unreachable"
    DeadEnd => "DeadEnd"
    CausalBreak => "CausalBreak"
    UnknownNode => "UnknownNode"
  }
}

///|
/// Render a report as plain text for CLI and demo use.
pub fn render_report(r : Report) -> String {
  let mut out = "health=" +
    r.health.to_string() +
    " reachable=" +
    r.reachable_count.to_string() +
    "/" +
    r.node_count.to_string() +
    " issues=" +
    r.issues.length().to_string() +
    "\n"
  for issue in r.issues {
    out = out +
      "- [" +
      kind_name(issue.kind) +
      "] " +
      issue.node_id +
      ": " +
      issue.detail +
      " | fix: " +
      issue.fix +
      "\n"
  }
  out
}

///|
/// The bundled example: Fog Harbor Echo, 6 nodes, 2 paths.
/// Path A picks up the brass key; path B goes straight to the tower door,
/// which requires the key, so the checker reports one causal break and
/// health 80.
pub fn fog_harbor_echo() -> Graph {
  {
    start_id: "dock",
    nodes: [
      {
        id: "dock",
        title: "Foggy Dock",
        gives: "",
        requires: "",
        is_ending: false,
      },
      {
        id: "lighthouse",
        title: "Lighthouse Stairs",
        gives: "brass-key",
        requires: "",
        is_ending: false,
      },
      {
        id: "alley",
        title: "Back Alley",
        gives: "",
        requires: "",
        is_ending: false,
      },
      {
        id: "tower-door",
        title: "Tower Door",
        gives: "",
        requires: "brass-key",
        is_ending: false,
      },
      {
        id: "tower-top",
        title: "Tower Top",
        gives: "",
        requires: "",
        is_ending: false,
      },
      {
        id: "echo-ending",
        title: "Echo Ending",
        gives: "",
        requires: "",
        is_ending: true,
      },
    ],
    edges: [
      { from_id: "dock", to_id: "lighthouse", label: "A: climb for the key", },
      { from_id: "dock", to_id: "alley", label: "B: shortcut", },
      { from_id: "lighthouse", to_id: "tower-door", label: "unlock", },
      { from_id: "alley", to_id: "tower-door", label: "force the door", },
      { from_id: "tower-door", to_id: "tower-top", label: "enter", },
      { from_id: "tower-top", to_id: "echo-ending", label: "ring the bell", },
    ],
  }
}

///|
/// The repaired example: the alley now also grants the brass key, so
/// every path to the tower door carries it and health returns to 100.
pub fn fog_harbor_echo_fixed() -> Graph {
  let g = fog_harbor_echo()
  let nodes : Array[Node] = []
  for n in g.nodes {
    if n.id == "alley" {
      nodes.push({ ..n, gives: "brass-key", })
    } else {
      nodes.push(n)
    }
  }
  { ..g, nodes, }
}
