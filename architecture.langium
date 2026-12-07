grammar Architecture

entry Architecture: {Architecture} (nodes+=Component | flows+=Flow)*;
Component:
    ('@kind' '(' kind=ID ')')? 'node' name=ID (label=STRING)? '{'
        (variables+=Variable | ports+=Port | children+=Component | orders+=Order | flows+=Flow | layout=Layout | position=Position | branch=Branch | stored+=StoredValue |
         'note' notes+=STRING ';' | 'step' steps+=STRING ';' | 'trigger' trigger=ID ';')*
    '}';
Order: 'order' names+=ID ('->' names+=ID)* ';';
Layout: '@layout(' names+=ID (',' names+=ID)* ')' ';';
Position: '@position(' x=INT ',' y=INT ')' ';';
StoredValue: '@data(' value=STRING ')' ';';
Branch: '@branch(' event=STRING ')' ';';
Flow: 'flow' source=Endpoint '->' target=Endpoint ';';
Endpoint: owner=ID '.' port=ID;
Description: '@description(' text=STRING ')';
Variable: 'var' name=ID label=STRING ':' typeLabel=STRING description=Description? ';';
Port:
    direction=('in' | 'out')
    ('@' variable=ID | name=ID ('@' variable=ID | (label=STRING)? ':'
    (typeLabel=STRING | typeName=ID (array?='[]')?) description=Description?)) ';';

terminal ID: /[a-zA-Z_][a-zA-Z0-9_]*/;
terminal INT returns number: /-?[0-9]+/;
terminal STRING: /"(\\.|[^"\\])*"/;
hidden terminal WS: /\s+/;
hidden terminal COMMENT: /\/\/[^\r\n]*/;
