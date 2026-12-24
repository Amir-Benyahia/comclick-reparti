// Positions fixes au cours de toute la session. null = espace neutre.
export function tableLayout(seatCount){
  const count=Math.max(1,Math.min(4,Number(seatCount)||4))
  if(count===1)return {top:[1,null],bottom:[null,null]}
  if(count===2)return {top:[1,null],bottom:[null,2]}
  if(count===3)return {top:[1,null],bottom:[2,3]}
  return {top:[1,2],bottom:[3,4]}
}
