// 평가용 정답 지역 산출. run.ts가 아니라 별도 모듈에 두는 이유:
// run.ts는 모듈을 불러오는 것만으로 main()이 실행되는 실행 스크립트라,
// 테스트가 거기서 함수를 import하면 평가 전체가 통째로 돌아 버린다(실제로
// vitest가 API 키 없이 하네스를 실행해 결과 파일을 빈 값으로 덮어썼다).

/**
 * 보관처 이름에서 "그 물건을 잃어버린 동네"를 만든다.
 * "신당지구대" -> "신당", "서울광진경찰서" -> "서울광진".
 *
 * 왜 LLM에 맡기지 않는가: 지역을 LLM이 지어내면 그 이름이 실제 보관처 문자열과
 * 겹치지 않는 일이 잦고("인천서부경찰서"인데 이야기는 "청량리"), 그러면 지역을
 * 제대로 알아낸 쪽이 오히려 후보에서 정답을 지워 버리는 잘못된 평가가 된다.
 * 현실에서도 신당동에서 잃어버리면 신당지구대로 가므로, 이 대응을 결정론적으로
 * 고정하는 편이 더 충실한 시뮬레이션이다.
 */
export function regionFromStoragePlace(storagePlace: string | undefined): string {
  const name = (storagePlace ?? "").trim();
  if (!name) return "";
  const cut = name.search(/(경찰서|지구대|파출소|치안센터)/);
  return (cut > 0 ? name.slice(0, cut) : name).trim();
}
