# Orderbook Micro

I wrote this before the market simulators to see how the average fill price changes as a market sell order gets larger. Each try starts with the same three bid levels. The order fills at the highest bid first, then works down the book. Any unfilled quantity is cancelled immediately.

Open [index.html](index.html) locally in a browser. The whole app is in that file and works offline with zero dependencies. The interface is in Chinese.

Try selling 10 units, then 11. Both sales bring in 890. The extra unit goes unsold because the book is empty.

The tests run the matching code straight from the HTML file. From this directory, run

```sh
node test_orderbook.mjs
```
