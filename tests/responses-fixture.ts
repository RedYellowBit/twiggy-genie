export function events(id = "one"): any[] {
  const items = ["add_to_cart", "view_cart"].map((name, i) => ({
    type: "function_call",
    id: "item" + i,
    call_id: i ? "two" : id,
    name,
    arguments: "",
  }));
  const added = items.map((item, output_index) => ({
    type: "response.output_item.added",
    output_index,
    item,
  }));
  const parts = ['{"dish_id":"D0001","quantity":1}', "{}"];
  const delta = (i: number, delta: string) => ({
    type: "response.function_call_arguments.delta",
    output_index: i,
    item_id: items[i].id,
    delta,
  });
  const done = items.map((item, i) => ({
    type: "response.function_call_arguments.done",
    item_id: item.id,
    output_index: i,
    arguments: parts[i],
  }));
  return [
    ...added,
    delta(0, parts[0].slice(0, 9)),
    delta(1, "{"),
    delta(0, parts[0].slice(9)),
    delta(1, "}"),
    ...done,
    {
      type: "response.completed",
      response: {
        status: "completed",
        output: items.map((item, i) => ({ ...item, arguments: parts[i] })),
      },
    },
  ];
}
