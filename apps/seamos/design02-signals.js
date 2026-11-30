// In pin order, following board/bringup.py from the Design02 integer submission.
export const transactions = [
  { name: "Zero", input: [0, 0, 5, 6, 0, 0, 7, 8], output: [0, 0, 0, 0] },
  { name: "Identity", input: [1, 0, 18, 52, 0, 1, 86, 120], output: [18, 52, 86, 120] },
  { name: "Asymmetric", input: [1, 3, 5, 6, 2, 4, 7, 8], output: [19, 22, 43, 50] },
  { name: "Swap rows", input: [0, 1, 128, 1, 1, 0, 2, 255], output: [2, 255, 128, 1] },
  { name: "Wraparound", input: [255, 255, 255, 255, 255, 255, 255, 255], output: [2, 2, 2, 2] },
];
export function transactionSteps(example) {
  return [
    { type: "reset" },
    ...example.input.map((value) => ({ type: "writeByte", value })),
    ...Array.from({ length: 7 }, () => ({ type: "busyCycle" })),
    ...[0, 1, 2, 3].map((value) => ({ type: "readResult", value })),
  ];
}
