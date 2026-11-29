function countEven(numbers) {
  return numbers.filter((n) => n % 2 === 0).length;
}

console.log(countEven([1, 2, 3, 4]));
