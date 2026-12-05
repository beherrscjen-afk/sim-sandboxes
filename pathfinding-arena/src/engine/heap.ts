/**
 * Deterministic binary min-heap for priority queues.
 */
export class MinHeap<T> {
  private readonly data: T[] = [];
  private readonly compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  get size(): number {
    return this.data.length;
  }

  clear(): void {
    this.data.length = 0;
  }

  push(item: T): void {
    this.data.push(item);
    this.bubbleUp(this.data.length - 1);
  }

  pop(): T | undefined {
    const len = this.data.length;
    if (len === 0) {
      return undefined;
    }
    const top = this.data[0];
    const last = this.data.pop()!;
    if (len > 1) {
      this.data[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  toArray(): readonly T[] {
    return this.data;
  }

  private bubbleUp(index: number): void {
    let idx = index;
    const item = this.data[idx];
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const parent = this.data[parentIdx];
      if (this.compare(item, parent) >= 0) {
        break;
      }
      this.data[idx] = parent;
      idx = parentIdx;
    }
    this.data[idx] = item;
  }

  private sinkDown(index: number): void {
    let idx = index;
    const length = this.data.length;
    const item = this.data[idx];
    while (true) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let smallestIdx = -1;
      let smallestItem = item;

      if (left < length && this.compare(this.data[left], smallestItem) < 0) {
        smallestIdx = left;
        smallestItem = this.data[left];
      }
      if (right < length && this.compare(this.data[right], smallestItem) < 0) {
        smallestIdx = right;
        smallestItem = this.data[right];
      }
      if (smallestIdx === -1) {
        break;
      }
      this.data[idx] = smallestItem;
      idx = smallestIdx;
    }
    this.data[idx] = item;
  }
}
