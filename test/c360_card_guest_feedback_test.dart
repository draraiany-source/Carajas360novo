import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:servico_conecta/shared/widgets/c360_ui.dart';

void main() {
  testWidgets('C360Card preserves Material feedback for ListTile', (tester) async {
    var taps = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(body: C360Card(
        child: ListTile(title: const Text('Atalho QA'), onTap: () => taps++),
      )),
    ));
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Atalho QA'));
    await tester.pumpAndSettle();
    expect(taps, 1);
    expect(tester.takeException(), isNull);
  });
}
